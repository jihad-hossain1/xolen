pub mod config;
pub mod error;
pub mod jobs;
pub mod platform;
pub mod services;
pub mod tools;
pub mod vfs;

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::Arc;

    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use crate::jobs::manager::{ConflictStrategy, JobKind, JobManager, JobStatus};
    use crate::services::app_manager::parse_desktop_file;
    use crate::services::disk_map::scan_disk_map;
    use crate::services::file_viewer::{read_hex_chunk, read_text_file, srt_to_vtt};
    use crate::services::lan_server::LanServerManager;
    use crate::services::sqlite_reader::{list_tables, query_table_page};
    use crate::services::vault::VaultService;
    use crate::tools::batch_rename::{
        apply_batch_rename, preview_batch_rename, BatchRenameRule, CaseTransform,
    };
    use crate::tools::search::{search_files, SearchQuery};
    use crate::vfs::archive::{create_zip_archive, delete_from_zip, extract_archive};
    use crate::vfs::{ListOptions, SortField, SortOrder, VfsRouter};

    #[tokio::test]
    async fn local_fs_crud_and_sorting() {
        let dir = TempDir::new().unwrap();
        let router = VfsRouter::with_default_providers();

        let sub = dir.path().join("alpha_dir");
        let f1 = dir.path().join("zeta.txt");
        let f2 = dir.path().join(".hidden");

        router.create_dir(&format!("file://{}", sub.display())).await.unwrap();
        router.create_file(&format!("file://{}", f1.display())).await.unwrap();
        router.create_file(&format!("file://{}", f2.display())).await.unwrap();

        let opts = ListOptions {
            show_hidden: false,
            hidden_paths: vec![],
            sort_field: SortField::Name,
            sort_order: SortOrder::Asc,
            folders_first: true,
        };
        let entries = router
            .list_dir(&format!("file://{}", dir.path().display()), &opts)
            .await
            .unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "alpha_dir");
        assert_eq!(entries[1].name, "zeta.txt");

        let sql_gz = dir.path().join("dump.sql.gz");
        let tar_gz = dir.path().join("bundle.tar.gz");
        router.create_file(&format!("file://{}", sql_gz.display())).await.unwrap();
        router.create_file(&format!("file://{}", tar_gz.display())).await.unwrap();
        let sql_stat = router.stat(&format!("file://{}", sql_gz.display())).await.unwrap();
        let tar_stat = router.stat(&format!("file://{}", tar_gz.display())).await.unwrap();
        assert_eq!(sql_stat.kind, crate::vfs::EntryKind::File);
        assert_eq!(tar_stat.kind, crate::vfs::EntryKind::Archive);

        let renamed = dir.path().join("beta.txt");
        router
            .rename(
                &format!("file://{}", f1.display()),
                &format!("file://{}", renamed.display()),
            )
            .await
            .unwrap();
        assert!(renamed.exists());

        router
            .delete(&format!("file://{}", renamed.display()), true)
            .await
            .unwrap();
        assert!(!renamed.exists());
    }

    #[test]
    fn batch_rename_preview_and_apply() {
        let dir = TempDir::new().unwrap();
        let a = dir.path().join("photo_one.JPG");
        let b = dir.path().join("photo_two.JPG");
        fs::write(&a, b"a").unwrap();
        fs::write(&b, b"b").unwrap();

        let paths = vec![
            a.to_string_lossy().to_string(),
            b.to_string_lossy().to_string(),
        ];
        let rule = BatchRenameRule {
            find: "photo_".to_string(),
            replace: "trip_".to_string(),
            add_counter: true,
            counter_start: 1,
            counter_step: 1,
            counter_padding: 2,
            case_transform: CaseTransform::Lowercase,
            new_extension: Some("jpg".to_string()),
            ..Default::default()
        };

        let preview = preview_batch_rename(&paths, &rule).unwrap();
        assert_eq!(preview[0].new_name, "trip_one01.jpg");
        assert_eq!(preview[1].new_name, "trip_two02.jpg");
        assert!(preview.iter().all(|p| p.conflict.is_none()));

        let count = apply_batch_rename(&paths, &rule).unwrap();
        assert_eq!(count, 2);
        assert!(dir.path().join("trip_one01.jpg").exists());
        assert!(dir.path().join("trip_two02.jpg").exists());
    }

    #[tokio::test]
    async fn search_by_name_and_content() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("notes.md"), "Hello XOLEN world").unwrap();
        fs::write(dir.path().join("other.txt"), "Unrelated content").unwrap();

        let hits = search_files(
            SearchQuery {
                root_path: dir.path().to_string_lossy().to_string(),
                name_pattern: "*.md".to_string(),
                content_query: Some("xolen".to_string()),
                ..Default::default()
            },
            CancellationToken::new(),
        )
        .await
        .unwrap();

        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].entry.name, "notes.md");
        assert!(hits[0].matched_line.as_deref().unwrap().contains("XOLEN"));
        assert_eq!(hits[0].matched_line_number, Some(1));
    }

    #[tokio::test]
    async fn search_advanced_filters_duplicates_empty_and_streaming() {
        use crate::tools::search::{search_files_streaming, EntryTypeFilter, SearchMode};
        use std::sync::{Arc, Mutex};

        let dir_a = TempDir::new().unwrap();
        let dir_b = TempDir::new().unwrap();

        fs::write(dir_a.path().join("alpha.rs"), "line1\nfn main_token_42() {}\n").unwrap();
        fs::write(dir_a.path().join("empty.txt"), "").unwrap();
        fs::write(dir_a.path().join("dup1.bin"), b"EXACT-DUP-DATA").unwrap();
        fs::write(dir_a.path().join("same_size_diff.bin"), b"OTHER-DUP-DATA").unwrap();

        let nm = dir_a.path().join("node_modules");
        fs::create_dir_all(&nm).unwrap();
        fs::write(nm.join("ignored.rs"), "fn main_token_42() {}").unwrap();

        let nested = dir_a.path().join("a").join("b");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("deep.rs"), "fn main_token_42() { /* deep */ }").unwrap();

        fs::write(dir_b.path().join("dup2.bin"), b"EXACT-DUP-DATA").unwrap();

        // 1. Exclude + max_depth + extension + content regex + line number
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev_clone = events.clone();
        let hits = search_files_streaming(
            "s-1".to_string(),
            SearchQuery {
                root_path: dir_a.path().to_string_lossy().to_string(),
                content_query: Some(r"main_token_\d+".to_string()),
                content_regex: true,
                entry_type: EntryTypeFilter::Files,
                extensions: vec!["rs".to_string()],
                exclude_patterns: vec!["node_modules".to_string()],
                max_depth: Some(1),
                ..Default::default()
            },
            CancellationToken::new(),
            Some(Arc::new(move |evt| ev_clone.lock().unwrap().push(evt))),
        )
        .await
        .unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].entry.name, "alpha.rs");
        assert_eq!(hits[0].matched_line_number, Some(2));
        assert!(events.lock().unwrap().iter().any(|e| e.done));

        // 2. Empty files mode
        let empties = search_files(
            SearchQuery {
                root_path: dir_a.path().to_string_lossy().to_string(),
                mode: SearchMode::Empty,
                ..Default::default()
            },
            CancellationToken::new(),
        )
        .await
        .unwrap();
        assert_eq!(empties.len(), 1);
        assert_eq!(empties[0].entry.name, "empty.txt");

        // 3. Multi-root two-stage Duplicate Finder ignores same-size different-content file
        let dups = search_files(
            SearchQuery {
                root_path: dir_a.path().to_string_lossy().to_string(),
                root_paths: vec![
                    dir_a.path().to_string_lossy().to_string(),
                    dir_b.path().to_string_lossy().to_string(),
                ],
                mode: SearchMode::Duplicates,
                ..Default::default()
            },
            CancellationToken::new(),
        )
        .await
        .unwrap();
        assert_eq!(dups.len(), 2);
        let names: Vec<&str> = dups.iter().map(|h| h.entry.name.as_str()).collect();
        assert!(names.contains(&"dup1.bin"));
        assert!(names.contains(&"dup2.bin"));
        assert!(!names.contains(&"same_size_diff.bin"));
        assert_eq!(dups[0].duplicate_group, dups[1].duplicate_group);
    }

    #[tokio::test]
    async fn job_manager_copy_completes() {
        let src_dir = TempDir::new().unwrap();
        let dst_dir = TempDir::new().unwrap();
        let file = src_dir.path().join("sample.bin");
        fs::write(&file, vec![42u8; 4096]).unwrap();

        let mgr = Arc::new(JobManager::new());
        let id = mgr.start_transfer(
            JobKind::Copy,
            vec![file.to_string_lossy().to_string()],
            dst_dir.path().to_string_lossy().to_string(),
            ConflictStrategy::Overwrite,
            Arc::new(|_| {}),
        );

        for _ in 0..50 {
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            let jobs = mgr.list_jobs();
            if let Some(j) = jobs.iter().find(|j| j.id == id) {
                if j.status == JobStatus::Completed {
                    assert!(dst_dir.path().join("sample.bin").exists());
                    return;
                }
            }
        }
        panic!("Copy job did not complete in time");
    }

    #[tokio::test]
    async fn archive_zip_vfs_roundtrip() {
        let dir = TempDir::new().unwrap();
        let src_folder = dir.path().join("docs");
        fs::create_dir_all(&src_folder).unwrap();
        fs::write(src_folder.join("readme.txt"), "Hello from archive!").unwrap();
        fs::write(src_folder.join("extra.txt"), "Delete me").unwrap();

        let zip_path = dir.path().join("bundle.zip");
        let packed = create_zip_archive(
            &[src_folder.to_string_lossy().to_string()],
            &zip_path,
        )
        .unwrap();
        assert_eq!(packed, 2);

        let router = VfsRouter::with_default_providers();
        let root_entries = router
            .list_dir(
                &format!("archive://{}!", zip_path.display()),
                &ListOptions::default(),
            )
            .await
            .unwrap();
        assert_eq!(root_entries.len(), 1);
        assert_eq!(root_entries[0].name, "docs");

        let inner_uri = format!("archive://{}!docs/readme.txt", zip_path.display());
        let text = read_text_file(&router, &inner_uri, 1024).await.unwrap();
        assert_eq!(text.content, "Hello from archive!");

        let chunk = read_hex_chunk(&router, &inner_uri, 0, 5).await.unwrap();
        assert_eq!(chunk.bytes, b"Hello");

        let removed = delete_from_zip(&zip_path, &["docs/extra.txt".to_string()]).unwrap();
        assert_eq!(removed, 1);

        let extract_dir = dir.path().join("out");
        let extracted = extract_archive(&zip_path, None, &extract_dir).unwrap();
        assert_eq!(extracted, 1);
        assert!(extract_dir.join("docs/readme.txt").exists());
        assert!(!extract_dir.join("docs/extra.txt").exists());
    }

    #[test]
    fn sqlite_reader_lists_and_pages() {
        let dir = TempDir::new().unwrap();
        let db_path = dir.path().join("test.db");
        let conn = rusqlite::Connection::open(&db_path).unwrap();
        conn.execute(
            "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO users (name) VALUES ('Alice'), ('Bob')", [])
            .unwrap();
        drop(conn);

        let tables = list_tables(&db_path).unwrap();
        assert_eq!(tables.len(), 1);
        assert_eq!(tables[0].name, "users");
        assert_eq!(tables[0].row_count, 2);

        let page = query_table_page(&db_path, "users", 10, 0).unwrap();
        assert_eq!(page.columns, vec!["id", "name"]);
        assert_eq!(page.rows.len(), 2);
        assert_eq!(page.rows[0][1], "Alice");
    }

    #[test]
    fn srt_subtitle_converts_to_vtt() {
        let srt = "1\n00:00:01,000 --> 00:00:03,500\nHello world\n";
        let vtt = srt_to_vtt(srt);
        assert!(vtt.starts_with("WEBVTT"));
        assert!(vtt.contains("00:00:01.000 --> 00:00:03.500"));
    }

    #[tokio::test]
    async fn disk_map_aggregates_and_sorts_sizes() {
        let dir = TempDir::new().unwrap();
        let big_dir = dir.path().join("big");
        let small_dir = dir.path().join("small");
        fs::create_dir_all(&big_dir).unwrap();
        fs::create_dir_all(&small_dir).unwrap();
        fs::write(big_dir.join("a.bin"), vec![1u8; 4096]).unwrap();
        fs::write(small_dir.join("b.bin"), vec![2u8; 256]).unwrap();

        let tree = scan_disk_map(dir.path().to_string_lossy().to_string(), 3)
            .await
            .unwrap();
        assert_eq!(tree.size, 4096 + 256);
        assert_eq!(tree.file_count, 2);
        assert_eq!(tree.children[0].name, "big");
        assert_eq!(tree.children[1].name, "small");
    }

    #[test]
    fn disk_overview_compute_dir_usage_and_restricted() {
        let dir = TempDir::new().unwrap();
        let nested = dir.path().join("nested");
        fs::create_dir_all(&nested).unwrap();
        fs::write(dir.path().join("a.bin"), vec![1u8; 100]).unwrap();
        fs::write(nested.join("b.bin"), vec![2u8; 250]).unwrap();

        let (size, count, restricted) =
            crate::services::disk_map::compute_dir_usage(dir.path());
        assert_eq!(size, 350);
        assert_eq!(count, 2);
        assert!(!restricted);

        let missing = dir.path().join("does-not-exist");
        let (msize, mcount, mrestricted) =
            crate::services::disk_map::compute_dir_usage(&missing);
        assert_eq!(msize, 0);
        assert_eq!(mcount, 0);
        assert!(mrestricted);
    }

    #[test]
    fn parse_df_pk_and_windows_logical_disks() {
        let df_out = "Filesystem 1024-blocks Used Available Capacity Mounted on\n\
                      /dev/nvme0n1p2 500000 300000 200000 60% /\n";
        let (total, used, free) = crate::vfs::drives::parse_df_pk_bytes(df_out).unwrap();
        assert_eq!(total, 500_000 * 1024);
        assert_eq!(used, 300_000 * 1024);
        assert_eq!(free, 200_000 * 1024);

        let win_json = r#"[{"DeviceID":"C:","VolumeName":"System","FileSystem":"NTFS","Size":1000,"FreeSpace":250,"DriveType":3},{"DeviceID":"E:","VolumeName":"","FileSystem":"exFAT","Size":500,"FreeSpace":400,"DriveType":2}]"#;
        let drives = crate::vfs::drives::parse_windows_logical_disks(win_json);
        assert_eq!(drives.len(), 2);
        assert_eq!(drives[0].label, "System (C:)");
        assert_eq!(drives[0].used_bytes, 750);
        assert_eq!(drives[0].free_bytes, 250);
        assert!(!drives[0].is_removable);
        assert_eq!(drives[1].label, "Local Disk (E:)");
        assert!(drives[1].is_removable);
    }

    #[test]
    fn vault_encrypt_lock_unlock_and_extract() {
        let dir = TempDir::new().unwrap();
        let vault_dir = dir.path().join("vault");
        let secret_file = dir.path().join("secret.txt");
        fs::write(&secret_file, b"Top secret XOLEN payload").unwrap();

        let vault = VaultService::new(vault_dir.clone());
        assert!(!vault.status().initialized);

        let init_res = vault.init("my-strong-pass").unwrap();
        assert!(init_res.status.initialized && init_res.status.unlocked);
        assert!(init_res.status.has_recovery_key);
        assert!(!init_res.recovery_key.is_empty());

        let added = vault
            .add_files(&[secret_file.to_string_lossy().to_string()], false)
            .unwrap();
        assert_eq!(added.len(), 1);

        // Ensure ciphertext on disk does not contain plaintext
        let blob = fs::read(vault_dir.join("blobs").join(format!("{}.enc", added[0].id))).unwrap();
        assert!(!blob.windows(10).any(|w| w == b"Top secret"));

        vault.lock();
        assert!(!vault.status().unlocked);
        assert!(vault.unlock("wrong-password").is_err());
        assert!(vault.unlock("my-strong-pass").is_ok());

        let out_dir = dir.path().join("restored");
        let restored = vault.extract_file(&added[0].id, &out_dir).unwrap();
        assert_eq!(fs::read(restored).unwrap(), b"Top secret XOLEN payload");

        vault.delete_file(&added[0].id).unwrap();
        assert!(vault.list_entries().unwrap().is_empty());
    }

    #[test]
    fn vault_recovery_key_change_password_and_reset() {
        let dir = TempDir::new().unwrap();
        let vault_dir = dir.path().join("vault");
        let secret_file = dir.path().join("note.txt");
        fs::write(&secret_file, b"Recoverable vault content").unwrap();

        let vault = VaultService::new(vault_dir);
        let init_res = vault.init("pass-1").unwrap();
        let rk1 = init_res.recovery_key;

        let added = vault
            .add_files(&[secret_file.to_string_lossy().to_string()], false)
            .unwrap();

        // Change password
        assert!(vault.change_password("wrong-pass", "pass-2").is_err());
        vault.change_password("pass-1", "pass-2").unwrap();
        vault.lock();
        assert!(vault.unlock("pass-1").is_err());
        assert!(vault.unlock("pass-2").is_ok());

        // Regenerate recovery key (invalidates rk1)
        let rk2 = vault.regenerate_recovery_key().unwrap();
        assert_ne!(rk1, rk2);
        vault.lock();

        // Recover with old key fails, new key (case/dash insensitive) succeeds and sets pass-3
        assert!(vault.recover_with_key(&rk1, "pass-3").is_err());
        let recovered = vault
            .recover_with_key(&rk2.to_lowercase().replace('-', " "), "pass-3")
            .unwrap();
        assert!(recovered.unlocked);

        // File is still intact and decrypts cleanly
        let out_dir = dir.path().join("out");
        let extracted = vault.extract_file(&added[0].id, &out_dir).unwrap();
        assert_eq!(fs::read(extracted).unwrap(), b"Recoverable vault content");

        // Verify pass-3 works after lock
        vault.lock();
        assert!(vault.unlock("pass-2").is_err());
        assert!(vault.unlock("pass-3").is_ok());

        // Reset wipes everything so a brand new vault can be created
        let wiped = vault.reset_vault().unwrap();
        assert!(!wiped.initialized);
        assert!(!wiped.unlocked);
        assert!(vault.init("fresh-pass").is_ok());
    }

    #[test]
    fn vault_encrypts_and_extracts_directories_and_multiple_items() {
        let dir = TempDir::new().unwrap();
        let vault_dir = dir.path().join("vault");
        let folder = dir.path().join("project_secret");
        let nested = folder.join("sub");
        fs::create_dir_all(&nested).unwrap();
        fs::write(folder.join("root.txt"), b"root data").unwrap();
        fs::write(nested.join("deep.txt"), b"deep data").unwrap();
        let single_file = dir.path().join("standalone.txt");
        fs::write(&single_file, b"single data").unwrap();

        let vault = VaultService::new(vault_dir);
        vault.init("dir-pass").unwrap();

        let added = vault
            .add_files(
                &[
                    folder.to_string_lossy().to_string(),
                    single_file.to_string_lossy().to_string(),
                ],
                true,
            )
            .unwrap();
        assert_eq!(added.len(), 2);
        assert!(added[0].is_dir);
        assert!(!added[1].is_dir);
        // Originals were removed
        assert!(!folder.exists());
        assert!(!single_file.exists());

        let out_dir = dir.path().join("restored");
        let restored_dir = vault.extract_file(&added[0].id, &out_dir).unwrap();
        let restored_path = std::path::PathBuf::from(restored_dir);
        assert_eq!(fs::read(restored_path.join("root.txt")).unwrap(), b"root data");
        assert_eq!(
            fs::read(restored_path.join("sub").join("deep.txt")).unwrap(),
            b"deep data"
        );

        let restored_file = vault.extract_file(&added[1].id, &out_dir).unwrap();
        assert_eq!(fs::read(restored_file).unwrap(), b"single data");
    }

    #[test]
    fn desktop_file_parser_reads_metadata() {
        let dir = TempDir::new().unwrap();
        let f = dir.path().join("demo.desktop");
        fs::write(
            &f,
            "[Desktop Entry]\nName=Demo App\nComment=Test app\nExec=/usr/bin/demo %U\nCategories=Utility;Development;\n",
        )
        .unwrap();
        let parsed = parse_desktop_file(&f, false).unwrap();
        assert_eq!(parsed.name, "Demo App");
        assert_eq!(parsed.categories, vec!["Utility", "Development"]);
    }

    #[test]
    fn lan_server_port_check_detects_in_use_port() {
        let listener = std::net::TcpListener::bind(("0.0.0.0", 0)).unwrap();
        let bound_port = listener.local_addr().unwrap().port();

        let busy = crate::services::lan_server::check_port_available(bound_port, Some("0.0.0.0"));
        assert!(!busy.available);
        assert_eq!(busy.port, bound_port);
        assert!(busy.suggested_port.is_some());
        assert_ne!(busy.suggested_port, Some(bound_port));

        let invalid = crate::services::lan_server::check_port_available(0, None);
        assert!(!invalid.available);
        assert!(invalid.suggested_port.is_some());

        let bad_ip = crate::services::lan_server::check_port_available(bound_port, Some("999.1.1.1"));
        assert!(!bad_ip.available);

        drop(listener);
        let free = crate::services::lan_server::check_port_available(bound_port, Some("0.0.0.0"));
        assert!(free.available);
    }

    #[tokio::test]
    async fn lan_web_server_lists_and_enforces_pin() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("hello.txt"), "LAN content!").unwrap();
        fs::write(dir.path().join(".secret"), "hidden secret").unwrap();
        let hidden_dir = dir.path().join(".hidden_dir");
        fs::create_dir_all(&hidden_dir).unwrap();
        fs::write(hidden_dir.join("inside.txt"), "nested secret").unwrap();

        let mgr = LanServerManager::new();
        let st = mgr
            .start(
                crate::services::lan_server::LanServerStartOptions {
                    id: "default".to_string(),
                    name: "LAN Server".to_string(),
                    root_dir: dir.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: Some("4321".to_string()),
                    exclude_hidden: true,
                    allowed_ips: Vec::new(),
                    allow_localhost: true,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();
        assert!(st.running);
        assert!(st.exclude_hidden);
        assert!(st.qr_svg.is_some());

        let base = format!("http://127.0.0.1:{}", st.port);
        let client = reqwest::Client::new();

        // Meta endpoint reports pin_protected accurately
        let meta: serde_json::Value = client
            .get(format!("{base}/api/meta"))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(meta["pin_protected"], true);

        // Wrong PIN rejected
        let unauth = client.get(format!("{base}/api/list?pin=0000")).send().await.unwrap();
        assert_eq!(unauth.status().as_u16(), 401);

        // Correct PIN lists visible files only (hidden excluded)
        let ok = client.get(format!("{base}/api/list?pin=4321")).send().await.unwrap();
        assert_eq!(ok.status().as_u16(), 200);
        let body = ok.text().await.unwrap();
        assert!(body.contains("hello.txt"));
        assert!(!body.contains(".secret"));
        assert!(!body.contains(".hidden_dir"));

        // Direct access to hidden dir or files is blocked with 403
        let list_hidden = client
            .get(format!("{base}/api/list?path=.hidden_dir&pin=4321"))
            .send()
            .await
            .unwrap();
        assert_eq!(list_hidden.status().as_u16(), 403);

        let dl_hidden = client
            .get(format!("{base}/api/download?path=.secret&pin=4321"))
            .send()
            .await
            .unwrap();
        assert_eq!(dl_hidden.status().as_u16(), 403);

        let dl_nested = client
            .get(format!("{base}/api/download?path=.hidden_dir/inside.txt&pin=4321"))
            .send()
            .await
            .unwrap();
        assert_eq!(dl_nested.status().as_u16(), 403);

        // Download works
        let dl = client
            .get(format!("{base}/api/download?path=hello.txt&pin=4321"))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert_eq!(dl, "LAN content!");

        let stopped = mgr.stop("default");
        assert!(!stopped.running);
    }

    #[test]
    fn image_dimensions_reads_png_header() {
        let dir = TempDir::new().unwrap();
        let img_path = dir.path().join("sample.png");
        let img = image::RgbImage::new(12, 8);
        img.save(&img_path).unwrap();

        let dims = crate::services::thumbnails::get_image_dimensions(&img_path).unwrap();
        assert_eq!(dims.width, 12);
        assert_eq!(dims.height, 8);
    }

    #[test]
    fn app_config_defaults_missing_icon_style_to_outline() {
        let legacy_json = r#"{
            "favorites": [],
            "hidden_paths": [],
            "show_hidden": false,
            "folders_first": true,
            "sort_field": "name",
            "sort_order": "asc",
            "root_mode": false,
            "toolbar_buttons": []
        }"#;
        let cfg: crate::config::store::AppConfig = serde_json::from_str(legacy_json).unwrap();
        assert_eq!(cfg.theme, "system");
        assert_eq!(cfg.icon_style, "outline");
        assert_eq!(cfg.terminal_mode, "system");
        assert_eq!(cfg.custom_terminal_command, "");
        assert_eq!(cfg.ui_zoom, 100);
    }

    #[test]
    fn custom_terminal_command_replaces_dir_placeholder() {
        let (bin, args) = crate::services::ssh_shell::build_custom_terminal_args(
            r#"alacritty --working-directory "{dir}" -t "My Term""#,
            "/home/user/My Projects",
        )
        .unwrap();
        assert_eq!(bin, "alacritty");
        assert_eq!(
            args,
            vec!["--working-directory", "/home/user/My Projects", "-t", "My Term"]
        );

        assert!(crate::services::ssh_shell::build_custom_terminal_args("   ", "/tmp").is_none());
    }

    #[test]
    fn lan_server_parses_device_label_from_user_agent() {
        assert_eq!(
            crate::services::lan_server::parse_device_label(Some(
                "Mozilla/5.0 (Linux; Android 14; Pixel 8)"
            )),
            "Android"
        );
        assert_eq!(
            crate::services::lan_server::parse_device_label(Some(
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)"
            )),
            "iPhone"
        );
        assert_eq!(
            crate::services::lan_server::parse_device_label(Some(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
            )),
            "Windows"
        );
        assert_eq!(
            crate::services::lan_server::parse_device_label(None),
            "Device"
        );
    }

    #[test]
    fn lan_network_ip_cidr_and_private_validation() {
        use crate::services::lan_network::{
            canonicalize_ip, compile_allowlist, is_ip_allowed, is_private_or_local_ip,
            is_private_or_local_rule, parse_ip_rule, validate_ip_rule,
        };
        use std::net::IpAddr;

        // IPv4-mapped IPv6 canonicalization
        let mapped: IpAddr = "::ffff:192.168.1.42".parse().unwrap();
        assert_eq!(canonicalize_ip(mapped), "192.168.1.42".parse::<IpAddr>().unwrap());

        // Exact & CIDR matching
        let rules = compile_allowlist(&[
            "192.168.1.42".to_string(),
            "10.0.0.5/24".to_string(),
            "fe80::1/64".to_string(),
        ])
        .unwrap();
        assert!(is_ip_allowed("192.168.1.42".parse().unwrap(), &rules, false));
        assert!(is_ip_allowed("::ffff:192.168.1.42".parse().unwrap(), &rules, false));
        assert!(is_ip_allowed("10.0.0.250".parse().unwrap(), &rules, false));
        assert!(!is_ip_allowed("10.0.1.5".parse().unwrap(), &rules, false));
        assert!(is_ip_allowed("fe80::abcd".parse().unwrap(), &rules, false));
        assert!(!is_ip_allowed("192.168.1.99".parse().unwrap(), &rules, false));

        // Localhost toggle behavior
        assert!(is_ip_allowed("127.0.0.1".parse().unwrap(), &rules, true));
        assert!(is_ip_allowed("::1".parse().unwrap(), &rules, true));
        assert!(!is_ip_allowed("127.0.0.1".parse().unwrap(), &rules, false));

        // Empty allowlist allows all
        assert!(is_ip_allowed("8.8.8.8".parse().unwrap(), &[], false));

        // Private vs public classification
        assert!(is_private_or_local_ip("192.168.1.1".parse().unwrap()));
        assert!(is_private_or_local_ip("100.64.10.2".parse().unwrap())); // CGNAT / Tailscale
        assert!(is_private_or_local_ip("fc00::1".parse().unwrap()));
        assert!(!is_private_or_local_ip("8.8.8.8".parse().unwrap()));
        assert!(!is_private_or_local_rule(&parse_ip_rule("0.0.0.0/0").unwrap()));
        assert!(is_private_or_local_rule(&parse_ip_rule("192.168.0.0/16").unwrap()));
        assert!(!validate_ip_rule("192.168.1.1/33").valid);
        assert!(validate_ip_rule("192.168.1.42/24").is_cidr);
        assert_eq!(validate_ip_rule("192.168.1.42/24").normalized, "192.168.1.0/24");
    }

    #[test]
    fn lan_network_history_neighbors_scan_and_firewall_commands() {
        use crate::config::store::LanIpHistoryEntry;
        use crate::services::lan_network::{
            build_firewall_commands, parse_ip_neigh, parse_proc_net_arp, subnet_scan_candidates,
            upsert_ip_history,
        };
        use std::net::Ipv4Addr;

        // History upsert dedupes, preserves labels, and enforces cap
        let mut hist: Vec<LanIpHistoryEntry> = Vec::new();
        upsert_ip_history(&mut hist, "192.168.1.10", Some("My Phone".into()), 100, 3);
        upsert_ip_history(&mut hist, "192.168.1.20", None, 110, 3);
        upsert_ip_history(&mut hist, "192.168.1.10", None, 120, 3);
        assert_eq!(hist.len(), 2);
        assert_eq!(hist[0].value, "192.168.1.10");
        assert_eq!(hist[0].label.as_deref(), Some("My Phone"));
        upsert_ip_history(&mut hist, "192.168.1.30", None, 130, 3);
        upsert_ip_history(&mut hist, "192.168.1.40", None, 140, 3);
        assert_eq!(hist.len(), 3);
        assert_eq!(hist[0].value, "192.168.1.40");

        // ARP & ip neigh parsers
        let arp = "IP address HW type Flags HW address Mask Device\n\
                   192.168.1.1 0x1 0x2 aa:bb:cc:dd:ee:ff * wlan0\n\
                   192.168.1.2 0x1 0x0 00:00:00:00:00:00 * wlan0\n";
        let arp_peers = parse_proc_net_arp(arp);
        assert_eq!(arp_peers.len(), 1);
        assert_eq!(arp_peers[0].ip, "192.168.1.1");
        assert_eq!(arp_peers[0].interface.as_deref(), Some("wlan0"));

        let neigh = "192.168.1.50 dev eth0 lladdr 11:22:33:44:55:66 REACHABLE\n\
                     192.168.1.51 dev eth0 FAILED\n";
        let neigh_peers = parse_ip_neigh(neigh);
        assert_eq!(neigh_peers.len(), 1);
        assert_eq!(neigh_peers[0].ip, "192.168.1.50");
        assert!(neigh_peers[0].is_reachable);

        // Subnet scan candidates skip .0, .255, and self
        let cands = subnet_scan_candidates(Ipv4Addr::new(192, 168, 1, 10));
        assert_eq!(cands.len(), 253);
        assert!(!cands.contains(&Ipv4Addr::new(192, 168, 1, 0)));
        assert!(!cands.contains(&Ipv4Addr::new(192, 168, 1, 10)));
        assert!(!cands.contains(&Ipv4Addr::new(192, 168, 1, 255)));

        // Firewall command builders validate inputs cleanly
        let (ufw_apply, ufw_rm) =
            build_firewall_commands("ufw", 8080, "192.168.1.5", &["192.168.1.42".into()]).unwrap();
        assert_eq!(ufw_apply.len(), 1);
        assert_eq!(ufw_rm.len(), 1);
        assert!(ufw_apply[0].contains(&"192.168.1.42".to_string()));
        assert!(ufw_apply[0].contains(&"192.168.1.5".to_string()));

        let (fw_apply, fw_rm) =
            build_firewall_commands("firewalld", 8080, "0.0.0.0", &["192.168.1.0/24".into()])
                .unwrap();
        assert_eq!(fw_apply.len(), 1);
        assert_eq!(fw_rm.len(), 1);

        assert!(build_firewall_commands("ufw", 8080, "0.0.0.0", &["1.2.3.4;rm -rf /".into()]).is_err());

        // /etc/hosts & mDNS friendly device name helpers
        let hosts = crate::services::lan_network::parse_etc_hosts(
            "127.0.0.1 localhost\n\
             192.168.1.50 nas-box.lan nas # comment\n\
             ::1 localhost\n",
        );
        assert_eq!(hosts.get("192.168.1.50").map(String::as_str), Some("nas-box.lan"));
        assert!(!hosts.contains_key("127.0.0.1"));

        assert_eq!(
            crate::services::lan_network::clean_mdns_display_name(
                "ubuntu-pc [aa:bb:cc:dd:ee:ff]._workstation._tcp.local.",
                "_workstation._tcp.local.",
                "ubuntu-pc.local.",
            )
            .as_deref(),
            Some("ubuntu-pc")
        );
        assert_eq!(
            crate::services::lan_network::clean_mdns_display_name(
                "XOLEN LAN Server._http._tcp.local.",
                "_http._tcp.local.",
                "xolen.local.",
            )
            .as_deref(),
            Some("xolen.local")
        );

        // OUI vendor parser & randomized MAC detection (including multi-byte UTF-8 safety)
        let oui = crate::services::lan_network::parse_oui_database(
            "D4430E     (base 16)\t\tZhejiang Dahua Technology Co., Ltd.\n\
             Uberlândia  Minas Gerais  38405-202\n\
             001761     (base 16)\t\tPrivate\n\
             286FB9 Nokia Shanghai Bell\n",
        );
        assert_eq!(
            oui.get("D4430E").map(String::as_str),
            Some("Zhejiang Dahua Technology Co., Ltd.")
        );
        assert!(!oui.contains_key("001761"));
        assert_eq!(oui.get("286FB9").map(String::as_str), Some("Nokia Shanghai Bell"));

        assert!(crate::services::lan_network::is_randomized_mac("da:43:0e:51:4e:ca"));
        assert!(!crate::services::lan_network::is_randomized_mac("d4:43:0e:51:4e:ca"));

        // NetBIOS NBSTAT response parser
        let mut pkt = vec![0u8; 12]; // header
        pkt.push(0x01);
        pkt.push(b'A');
        pkt.push(0x00); // end of question name
        pkt.extend_from_slice(&[0; 10]); // QTYPE, QCLASS, TTL, RDLENGTH
        pkt.push(2); // 2 names
        // Entry 1: WORKGROUP group name (ignored)
        pkt.extend_from_slice(b"WORKGROUP      ");
        pkt.push(0x00);
        pkt.extend_from_slice(&0x8000u16.to_be_bytes());
        // Entry 2: OFFICE-PC unique <00> name
        pkt.extend_from_slice(b"OFFICE-PC      ");
        pkt.push(0x00);
        pkt.extend_from_slice(&0x0000u16.to_be_bytes());
        assert_eq!(
            crate::services::lan_network::parse_netbios_nbstat_response(&pkt).as_deref(),
            Some("OFFICE-PC")
        );
    }

    #[tokio::test]
    async fn lan_web_server_enforces_allowlist_and_hot_reloads() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("ok.txt"), "allowed").unwrap();

        let mgr = LanServerManager::new();
        let st = mgr
            .start(
                crate::services::lan_server::LanServerStartOptions {
                    id: "default".to_string(),
                    name: "LAN Server".to_string(),
                    root_dir: dir.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: None,
                    exclude_hidden: true,
                    allowed_ips: vec!["192.168.99.99".to_string()],
                    allow_localhost: false,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();
        assert!(st.running);
        assert!(!st.mdns_enabled);
        assert_eq!(st.bind_ip, "127.0.0.1");

        let base = format!("http://127.0.0.1:{}", st.port);
        let client = reqwest::Client::new();

        // Spoofed X-Forwarded-For must NOT bypass TCP peer allowlist check
        let blocked = client
            .get(format!("{base}/api/list"))
            .header("X-Forwarded-For", "192.168.99.99")
            .send()
            .await
            .unwrap();
        assert_eq!(blocked.status().as_u16(), 403);

        let clients = mgr.recent_clients("default");
        assert_eq!(clients.len(), 1);
        assert_eq!(clients[0].client_ip, "127.0.0.1");
        assert!(!clients[0].allowed);

        // Hot-reload allowlist live without restart
        mgr.update_access_control("default", vec!["127.0.0.1".to_string()], false)
            .unwrap();
        let ok = client.get(format!("{base}/api/list")).send().await.unwrap();
        assert_eq!(ok.status().as_u16(), 200);

        let clients_after = mgr.recent_clients("default");
        assert_eq!(clients_after[0].client_ip, "127.0.0.1");
        assert!(clients_after[0].allowed);
        assert_eq!(clients_after[0].hits, 2);

        mgr.stop("default");
    }

    #[tokio::test]
    async fn lan_web_server_api_list_supports_etag_304() {
        let dir = TempDir::new().unwrap();
        fs::write(dir.path().join("first.txt"), "v1").unwrap();

        let mgr = LanServerManager::new();
        let st = mgr
            .start(
                crate::services::lan_server::LanServerStartOptions {
                    id: "default".to_string(),
                    name: "LAN Server".to_string(),
                    root_dir: dir.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: None,
                    exclude_hidden: true,
                    allowed_ips: Vec::new(),
                    allow_localhost: true,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();

        let url = format!("http://127.0.0.1:{}/api/list", st.port);
        let client = reqwest::Client::new();

        let res1 = client.get(&url).send().await.unwrap();
        assert_eq!(res1.status().as_u16(), 200);
        let etag1 = res1
            .headers()
            .get("etag")
            .expect("ETag header missing")
            .to_str()
            .unwrap()
            .to_string();
        assert_eq!(res1.headers().get("cache-control").unwrap(), "no-cache");

        // Unchanged folder returns 304 Not Modified
        let res_304 = client
            .get(&url)
            .header("If-None-Match", &etag1)
            .send()
            .await
            .unwrap();
        assert_eq!(res_304.status().as_u16(), 304);

        // Weak ETag variant also matches
        let res_weak = client
            .get(&url)
            .header("If-None-Match", format!("W/{etag1}"))
            .send()
            .await
            .unwrap();
        assert_eq!(res_weak.status().as_u16(), 304);

        // Adding a file invalidates the ETag and returns 200 with a new ETag
        fs::write(dir.path().join("second.txt"), "v2").unwrap();
        let res2 = client
            .get(&url)
            .header("If-None-Match", &etag1)
            .send()
            .await
            .unwrap();
        assert_eq!(res2.status().as_u16(), 200);
        let etag2 = res2
            .headers()
            .get("etag")
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert_ne!(etag1, etag2);

        mgr.stop("default");
    }

    #[tokio::test]
    async fn lan_web_server_download_zip_enforces_security_and_includes_folders() {
        let dir = TempDir::new().unwrap();
        let outside = TempDir::new().unwrap();
        fs::write(outside.path().join("outside.txt"), "secret outside").unwrap();

        fs::write(dir.path().join("root.txt"), "hello root").unwrap();
        fs::write(dir.path().join(".hidden.txt"), "hidden").unwrap();
        let sub = dir.path().join("docs");
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("notes.md"), "# Notes").unwrap();
        fs::write(sub.join(".dotfile"), "secret inside dir").unwrap();

        #[cfg(unix)]
        let _ = std::os::unix::fs::symlink(
            outside.path().join("outside.txt"),
            sub.join("escape_link.txt"),
        );

        let mgr = LanServerManager::new();
        let st = mgr
            .start(
                crate::services::lan_server::LanServerStartOptions {
                    id: "default".to_string(),
                    name: "LAN Server".to_string(),
                    root_dir: dir.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: Some("1234".to_string()),
                    exclude_hidden: true,
                    allowed_ips: Vec::new(),
                    allow_localhost: true,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();

        let url = format!("http://127.0.0.1:{}/api/download-zip", st.port);
        let client = reqwest::Client::new();

        // Missing PIN -> 401
        let unauth = client
            .post(&url)
            .json(&serde_json::json!({ "paths": ["root.txt"] }))
            .send()
            .await
            .unwrap();
        assert_eq!(unauth.status().as_u16(), 401);

        // Path traversal -> 403
        let trav = client
            .post(&url)
            .header("x-xolen-pin", "1234")
            .json(&serde_json::json!({ "paths": ["../outside.txt"] }))
            .send()
            .await
            .unwrap();
        assert_eq!(trav.status().as_u16(), 403);

        // Hidden file directly requested -> 403
        let hidden = client
            .post(&url)
            .header("x-xolen-pin", "1234")
            .json(&serde_json::json!({ "paths": [".hidden.txt"] }))
            .send()
            .await
            .unwrap();
        assert_eq!(hidden.status().as_u16(), 403);

        // Valid multi-file + recursive folder ZIP download
        let ok = client
            .post(&url)
            .header("x-xolen-pin", "1234")
            .json(&serde_json::json!({
                "paths": ["root.txt", "docs"],
                "archive_name": "bundle.zip"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(ok.status().as_u16(), 200);
        assert_eq!(ok.headers().get("content-type").unwrap(), "application/zip");
        let bytes = ok.bytes().await.unwrap();

        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        let mut names = Vec::new();
        for i in 0..archive.len() {
            names.push(archive.by_index(i).unwrap().name().to_string());
        }
        assert!(names.iter().any(|n| n == "root.txt"));
        assert!(names.iter().any(|n| n == "docs/notes.md"));
        assert!(!names.iter().any(|n| n.contains(".dotfile")));
        assert!(!names.iter().any(|n| n.contains("escape_link")));

        mgr.stop("default");
    }

    #[test]
    fn pty_truncate_tail_utf8_handles_multibyte_boundaries() {
        use crate::services::pty_manager::truncate_tail_utf8;

        let mut buf = "✓ → ─ 🚀 ".repeat(100);
        assert!(buf.len() > 512);
        truncate_tail_utf8(&mut buf, 512);
        assert!(buf.len() <= 512);
        assert!(std::str::from_utf8(buf.as_bytes()).is_ok());

        // Shorter buffer is left untouched
        let mut short = "hello ✓".to_string();
        truncate_tail_utf8(&mut short, 512);
        assert_eq!(short, "hello ✓");
    }

    #[test]
    fn pty_decode_utf8_stream_chunk_reassembles_split_glyphs() {
        use crate::services::pty_manager::decode_utf8_stream_chunk;

        let source = "build ✓ done 🚀 ok";
        let bytes = source.as_bytes();
        let mut carry = Vec::new();
        let mut out = String::new();
        // Feed 1 byte at a time so every multi-byte char is split across reads
        for b in bytes {
            out.push_str(&decode_utf8_stream_chunk(&mut carry, &[*b]));
        }
        assert!(carry.is_empty());
        assert_eq!(out, source);
    }

    #[test]
    fn pty_password_prompt_matcher_rejects_log_false_positives() {
        use crate::services::pty_manager::looks_like_ssh_password_prompt;

        assert!(looks_like_ssh_password_prompt("user@192.168.1.5's password: "));
        assert!(looks_like_ssh_password_prompt("Password:"));
        assert!(looks_like_ssh_password_prompt("Enter password for user@host:"));
        assert!(looks_like_ssh_password_prompt("password for root@server:"));
        assert!(!looks_like_ssh_password_prompt("error: invalid password: too short"));
        assert!(!looks_like_ssh_password_prompt("{\"reset_password\": \"hint\"}"));
        assert!(!looks_like_ssh_password_prompt("compiling password_helper.rs\nDone!"));
    }

    #[tokio::test]
    async fn lan_web_server_runs_multiple_concurrent_instances() {
        use crate::services::lan_server::{mdns_host_slug, LanServerStartOptions};

        assert_eq!(mdns_host_slug("LAN Server", "default"), "xolen");
        assert_eq!(mdns_host_slug("Photos Share", "srv-2"), "xolen-photos-share");
        assert_eq!(mdns_host_slug("", "abc12345"), "xolen-abc12345");

        let dir_a = TempDir::new().unwrap();
        let dir_b = TempDir::new().unwrap();
        fs::write(dir_a.path().join("photo.jpg"), "img").unwrap();
        fs::write(dir_b.path().join("doc.pdf"), "pdf").unwrap();

        let mgr = LanServerManager::new();
        let st_a = mgr
            .start(
                LanServerStartOptions {
                    id: "photos".to_string(),
                    name: "Photos".to_string(),
                    root_dir: dir_a.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: Some("1111".to_string()),
                    exclude_hidden: true,
                    allowed_ips: Vec::new(),
                    allow_localhost: true,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();

        let st_b = mgr
            .start(
                LanServerStartOptions {
                    id: "docs".to_string(),
                    name: "Docs".to_string(),
                    root_dir: dir_b.path().to_path_buf(),
                    port: 0,
                    bind_ip: Some("127.0.0.1".to_string()),
                    pin: None,
                    exclude_hidden: true,
                    allowed_ips: Vec::new(),
                    allow_localhost: true,
                    mdns_enabled: Some(false),
                },
                None,
                None,
            )
            .await
            .unwrap();

        assert_ne!(st_a.port, st_b.port);
        assert_eq!(mgr.list_statuses().len(), 2);

        // Instance-aware port check flags conflict against other XOLEN share by name
        let conflict = mgr.check_port(st_a.port, Some("127.0.0.1"), Some("docs"));
        assert!(!conflict.available);
        assert!(conflict.message.unwrap_or_default().contains("Photos"));

        // Same instance checking its own running port is allowed
        let self_ok = mgr.check_port(st_a.port, Some("127.0.0.1"), Some("photos"));
        assert!(self_ok.available);

        let client = reqwest::Client::new();
        // Server A enforces its own PIN and serves only dir_a
        let a_unauth = client
            .get(format!("http://127.0.0.1:{}/api/list", st_a.port))
            .send()
            .await
            .unwrap();
        assert_eq!(a_unauth.status().as_u16(), 401);

        let a_items: serde_json::Value = client
            .get(format!("http://127.0.0.1:{}/api/list?pin=1111", st_a.port))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(a_items[0]["name"], "photo.jpg");

        // Server B is open and serves only dir_b
        let b_items: serde_json::Value = client
            .get(format!("http://127.0.0.1:{}/api/list", st_b.port))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(b_items[0]["name"], "doc.pdf");

        // Stopping server A must NOT affect server B
        mgr.stop("photos");
        assert!(!mgr.status("photos").running);
        assert!(mgr.status("docs").running);
        let b_still_ok = client
            .get(format!("http://127.0.0.1:{}/api/list", st_b.port))
            .send()
            .await
            .unwrap();
        assert_eq!(b_still_ok.status().as_u16(), 200);

        // stop_all tears down remaining instances
        mgr.stop_all();
        assert!(mgr.list_statuses().is_empty());
    }

    #[test]
    fn platform_capabilities_reports_valid_os() {
        let caps = crate::platform::PlatformCapabilities::current();
        assert!(!caps.platform.is_empty());
        assert!(caps.supports_drives);
        #[cfg(target_os = "windows")]
        {
            assert_eq!(caps.platform, "windows");
            assert!(caps.supports_trash);
            assert!(!caps.supports_root);
            assert!(caps.supports_app_manager);
        }
    }

    #[test]
    fn vfs_uri_parses_windows_and_posix_paths() {
        let win_raw = crate::vfs::VfsUri::parse(r"C:\Users\demo\notes.txt").unwrap();
        assert_eq!(win_raw.scheme, "file");
        assert_eq!(win_raw.path, r"C:\Users\demo\notes.txt");

        let win_file = crate::vfs::VfsUri::parse(r"file://C:\Users\demo").unwrap();
        assert_eq!(win_file.scheme, "file");
        assert_eq!(win_file.path, r"C:\Users\demo");

        let win_slash = crate::vfs::VfsUri::parse("file:///C:/Users/demo").unwrap();
        assert_eq!(win_slash.scheme, "file");
        assert_eq!(win_slash.path, "C:/Users/demo");

        let unc = crate::vfs::VfsUri::parse(r"\\fileserver\share\docs").unwrap();
        assert_eq!(unc.scheme, "file");
        assert_eq!(unc.path, r"\\fileserver\share\docs");
    }

    #[test]
    fn git_checkout_branch_rejects_invalid_names() {
        let tmp = TempDir::new().unwrap();
        assert!(crate::services::git_explorer::git_checkout_branch(tmp.path(), "").is_err());
        assert!(crate::services::git_explorer::git_checkout_branch(tmp.path(), "--help").is_err());
    }

    #[test]
    fn root_session_starts_locked_and_rejects_empty_password() {
        let session = crate::vfs::root_helper::RootSession::new();
        assert!(!session.is_unlocked());
        assert!(session.unlock(String::new()).is_err());
        assert!(!session.is_unlocked());
        session.lock();
        assert!(!session.is_unlocked());
    }

    #[test]
    fn legacy_config_dir_migrates_to_xolen() {
        let tmp = TempDir::new().unwrap();
        let legacy = tmp.path().join("linux-xplorar");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join("config.json"), "{}").unwrap();

        let target = tmp.path().join("xolen");
        crate::platform::migrate_legacy_dir_if_needed(&target);
        assert!(target.join("config.json").exists());
        assert!(!legacy.exists());
    }

    #[test]
    fn app_manager_classifies_low_level_system_packages() {
        use crate::services::app_manager::is_low_level_system_package;
        assert!(is_low_level_system_package("libssl3", "libs"));
        assert!(is_low_level_system_package("kernel-core", "System Environment/Kernel"));
        assert!(is_low_level_system_package("python3-urllib3", "python"));
        assert!(!is_low_level_system_package("firefox", "web"));
        assert!(!is_low_level_system_package("htop", "utils"));
    }

    #[test]
    fn encrypted_zip_roundtrip_and_rar_detection() {
        assert_eq!(
            crate::vfs::archive::detect_archive_format(std::path::Path::new("demo.rar")),
            Some(crate::vfs::archive::ArchiveFormat::Rar)
        );
        let dir = TempDir::new().unwrap();
        let src = dir.path().join("secret.txt");
        fs::write(&src, "top secret payload").unwrap();
        let out_zip = dir.path().join("secret.zip");
        let opts = crate::vfs::archive::ArchiveCreateOptions {
            format: "zip".to_string(),
            compression_level: "best".to_string(),
            password: Some("pw1234".to_string()),
        };
        let count = crate::vfs::archive::create_zip_archive_with_options(
            &[src.to_string_lossy().to_string()],
            &out_zip,
            &opts,
        )
        .unwrap();
        assert_eq!(count, 1);

        let dest = dir.path().join("out");
        let missing_pw =
            crate::vfs::archive::extract_archive_with_password(&out_zip, None, &dest, None);
        assert!(missing_pw.is_err());

        let extracted = crate::vfs::archive::extract_archive_with_password(
            &out_zip,
            None,
            &dest,
            Some("pw1234"),
        )
        .unwrap();
        assert_eq!(extracted, 1);
        assert_eq!(
            fs::read_to_string(dest.join("secret.txt")).unwrap(),
            "top secret payload"
        );

        // Rotate password pw1234 -> newpw999
        crate::vfs::archive::change_archive_password(&out_zip, Some("pw1234"), Some("newpw999"))
            .unwrap();
        let dest2 = dir.path().join("out2");
        assert!(crate::vfs::archive::extract_archive_with_password(
            &out_zip,
            None,
            &dest2,
            Some("pw1234")
        )
        .is_err());
        assert_eq!(
            crate::vfs::archive::extract_archive_with_password(
                &out_zip,
                None,
                &dest2,
                Some("newpw999")
            )
            .unwrap(),
            1
        );

        // Remove password completely
        crate::vfs::archive::change_archive_password(&out_zip, Some("newpw999"), None).unwrap();
        let dest3 = dir.path().join("out3");
        assert_eq!(
            crate::vfs::archive::extract_archive_with_password(&out_zip, None, &dest3, None)
                .unwrap(),
            1
        );
    }

    #[cfg(unix)]
    #[test]
    fn zipcrypto_cli_archive_extraction_with_password() {
        let dir = TempDir::new().unwrap();
        let src = dir.path().join("folder");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("hello.txt"), "zipcrypto content").unwrap();
        let zip_path = dir.path().join("legacy.zip");

        let status = std::process::Command::new("zip")
            .current_dir(dir.path())
            .args(["-r", "-P", "abc123", "legacy.zip", "folder"])
            .output();
        let Ok(out) = status else {
            return; // skip if zip CLI not installed
        };
        assert!(out.status.success(), "zip CLI failed");

        let dest = dir.path().join("ext");
        let no_pw = crate::vfs::archive::extract_archive_with_password(&zip_path, None, &dest, None);
        let no_pw_err = no_pw.unwrap_err().to_string();
        assert!(
            no_pw_err.contains("PASSWORD_REQUIRED:"),
            "expected PASSWORD_REQUIRED, got: {no_pw_err}"
        );

        let wrong_pw = crate::vfs::archive::extract_archive_with_password(
            &zip_path,
            None,
            &dest,
            Some("wrong"),
        );
        assert!(wrong_pw.is_err());

        let count = crate::vfs::archive::extract_archive_with_password(
            &zip_path,
            None,
            &dest,
            Some("abc123"),
        )
        .unwrap();
        assert_eq!(count, 1);
        assert_eq!(
            fs::read_to_string(dest.join("folder/hello.txt")).unwrap(),
            "zipcrypto content"
        );
    }

    #[test]
    fn dev_cleanup_scans_project_artifacts_safely() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();

        // node_modules with nested node_modules (should only report outer)
        let nm = root.join("web").join("node_modules");
        let nested_nm = nm.join("pkg").join("node_modules");
        fs::create_dir_all(&nested_nm).unwrap();
        fs::write(nm.join("a.js"), vec![1u8; 64]).unwrap();
        fs::write(nested_nm.join("b.js"), vec![1u8; 64]).unwrap();

        // Rust target WITH Cargo.toml
        let rust_proj = root.join("rust_app");
        let rust_target = rust_proj.join("target");
        fs::create_dir_all(&rust_target).unwrap();
        fs::write(rust_proj.join("Cargo.toml"), "[package]\nname = \"demo\"\n").unwrap();
        fs::write(rust_target.join("artifact.bin"), vec![2u8; 128]).unwrap();

        // Plain target dir WITHOUT Cargo.toml (must be ignored)
        let plain_target = root.join("plain").join("target");
        fs::create_dir_all(&plain_target).unwrap();
        fs::write(plain_target.join("keep.txt"), vec![3u8; 64]).unwrap();

        // Gradle build WITH build.gradle
        let android_proj = root.join("android_app");
        let android_build = android_proj.join("build");
        fs::create_dir_all(&android_build).unwrap();
        fs::write(android_proj.join("build.gradle"), "plugins {}\n").unwrap();
        fs::write(android_build.join("out.apk"), vec![4u8; 256]).unwrap();

        // Python __pycache__
        let py_cache = root.join("py_app").join("__pycache__");
        fs::create_dir_all(&py_cache).unwrap();
        fs::write(py_cache.join("mod.pyc"), vec![5u8; 32]).unwrap();

        let found = crate::services::dev_cleanup::scan_dev_cleanup(root).unwrap();
        let in_temp: Vec<_> = found
            .into_iter()
            .filter(|i| i.path.starts_with(&root.to_string_lossy().to_string()))
            .collect();

        assert!(in_temp.iter().any(|i| i.path == nm.to_string_lossy()));
        assert!(!in_temp.iter().any(|i| i.path == nested_nm.to_string_lossy()));
        assert!(in_temp.iter().any(|i| i.path == rust_target.to_string_lossy()));
        assert!(!in_temp.iter().any(|i| i.path == plain_target.to_string_lossy()));
        assert!(in_temp.iter().any(|i| i.path == android_build.to_string_lossy()));
        assert!(in_temp.iter().any(|i| i.path == py_cache.to_string_lossy()));
    }

    #[test]
    fn ssh_workspace_defaults_and_roundtrips_json() {
        let minimal: crate::services::ssh_shell::SshWorkspaceData =
            serde_json::from_str(r#"{"hosts":[{"id":"h1","label":"prod","address":"10.0.0.1"}]}"#)
                .unwrap();
        assert_eq!(minimal.hosts.len(), 1);
        assert_eq!(minimal.hosts[0].port, 22);
        assert!(minimal.groups.is_empty());
        assert!(minimal.identities.is_empty());
        assert!(minimal.snippets.is_empty());

        let json = serde_json::to_string(&minimal).unwrap();
        let back: crate::services::ssh_shell::SshWorkspaceData =
            serde_json::from_str(&json).unwrap();
        assert_eq!(back.hosts[0].label, "prod");
        assert_eq!(back.hosts[0].address, "10.0.0.1");
    }

    #[test]
    fn sftp_remote_path_helpers() {
        use crate::services::sftp_client::{join_remote_path, parent_remote_path};
        assert_eq!(join_remote_path("/", "etc"), "/etc");
        assert_eq!(join_remote_path("/root/", "app.tar.gz"), "/root/app.tar.gz");
        assert_eq!(join_remote_path("", "home"), "/home");
        assert_eq!(parent_remote_path("/root/apps/web"), "/root/apps");
        assert_eq!(parent_remote_path("/root"), "/");
        assert_eq!(parent_remote_path("/"), "/");
    }

    #[test]
    fn sftp_mode_and_passwd_parsing() {
        use crate::services::sftp_client::{format_unix_mode, parse_etc_passwd};
        assert_eq!(format_unix_mode(0o100755), ("rwxr-xr-x".to_string(), "0755".to_string()));
        assert_eq!(format_unix_mode(0o100644), ("rw-r--r--".to_string(), "0644".to_string()));

        let sample = "\
root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
deploy:x:1001:1001::/home/deploy:/bin/bash
ubuntu:x:1000:1000::/home/ubuntu:/bin/bash
";
        let users = parse_etc_passwd(sample);
        assert_eq!(users.len(), 4);
        assert_eq!(users[0].name, "root");
        assert!(users[0].is_login);
        assert_eq!(users[1].name, "deploy");
        assert!(users[1].is_login);
        assert_eq!(users[2].name, "ubuntu");
        assert!(users[2].is_login);
        assert_eq!(users[3].name, "daemon");
        assert!(!users[3].is_login);
    }

    #[test]
    fn ssh_keychain_generate_inspect_encrypt_and_manage_files() {
        use crate::services::ssh_keychain::{
            delete_managed_key_in_dir, generate_ssh_keypair, inspect_ssh_key,
            sanitize_key_filename, write_key_files_in_dir,
        };

        // Legacy SshIdentity defaults cleanly
        let legacy: crate::services::ssh_shell::SshIdentity =
            serde_json::from_str(r#"{"id":"i1","label":"prod"}"#).unwrap();
        assert_eq!(legacy.kind, "key");
        assert!(!legacy.is_encrypted);
        assert!(!legacy.is_managed);

        // Unencrypted ED25519 generation & inspection
        let kp = generate_ssh_keypair("ed25519", "test@xolen", None).unwrap();
        assert_eq!(kp.key_type, "ED25519");
        assert!(kp.fingerprint.starts_with("SHA256:"));
        assert!(kp.public_key.starts_with("ssh-ed25519 "));

        let info = inspect_ssh_key(Some(&kp.private_key), None, None, None);
        assert!(info.valid);
        assert!(!info.is_encrypted);
        assert_eq!(info.key_type.as_deref(), Some("ED25519"));
        assert_eq!(info.fingerprint.as_deref(), Some(kp.fingerprint.as_str()));
        assert!(info.public_key.as_deref().unwrap_or("").starts_with("ssh-ed25519 "));

        // Encrypted ECDSA P-256 key detects missing vs valid passphrase
        let enc = generate_ssh_keypair("ecdsa-p256", "enc@xolen", Some("s3cr3t!")).unwrap();
        assert_eq!(enc.key_type, "ECDSA P-256");

        let locked = inspect_ssh_key(Some(&enc.private_key), None, None, None);
        assert!(!locked.valid);
        assert!(locked.is_encrypted);
        assert!(locked.needs_passphrase);

        let unlocked = inspect_ssh_key(Some(&enc.private_key), Some("s3cr3t!"), None, None);
        assert!(unlocked.valid);
        assert!(unlocked.is_encrypted);
        assert!(!unlocked.needs_passphrase);
        assert_eq!(unlocked.fingerprint.as_deref(), Some(enc.fingerprint.as_str()));

        // Filename sanitization blocks traversal
        assert!(sanitize_key_filename("../evil").is_err());
        assert!(sanitize_key_filename("...").is_err());

        // Managed key file write/mode/delete roundtrip
        let tmp = tempfile::TempDir::new().unwrap();
        let paths = write_key_files_in_dir(
            tmp.path(),
            "id-test-1",
            Some(&kp.private_key),
            Some(&kp.public_key),
            None,
        )
        .unwrap();
        assert!(std::path::Path::new(&paths.key_path).is_file());
        assert!(paths
            .public_key_path
            .as_ref()
            .is_some_and(|p| std::path::Path::new(p).is_file()));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&paths.key_path).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }

        delete_managed_key_in_dir(tmp.path(), "id-test-1").unwrap();
        assert!(!std::path::Path::new(&paths.key_path).exists());
    }

    #[test]
    fn updater_semver_and_newer_version() {
        use crate::services::updater::{is_newer_version, parse_semver};

        assert_eq!(parse_semver("1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_semver("v1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_semver("V2.4.0-beta.1+meta"), Some((2, 4, 0)));
        assert_eq!(parse_semver("invalid"), None);

        assert!(is_newer_version("1.2.3", "1.2.4"));
        assert!(is_newer_version("1.2.3", "v1.3.0"));
        assert!(is_newer_version("1.2.3", "2.0.0"));
        assert!(!is_newer_version("1.2.3", "1.2.3"));
        assert!(!is_newer_version("1.2.3", "1.2.2"));
    }

    #[test]
    fn updater_sha256_matches_nist_vectors() {
        use crate::services::updater::sha256_bytes_hex;

        assert_eq!(
            sha256_bytes_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_bytes_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn updater_verify_file_sha256_rejects_mismatch() {
        use crate::services::updater::verify_file_sha256;

        let dir = TempDir::new().unwrap();
        let file = dir.path().join("pkg.bin");
        std::fs::write(&file, b"abc").unwrap();

        let good = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(verify_file_sha256(&file, good).is_ok());
        assert!(verify_file_sha256(&file, &good.to_uppercase()).is_ok());
        assert!(verify_file_sha256(&file, "").is_ok());

        let bad = "0000000000000000000000000000000000000000000000000000000000000000";
        assert!(verify_file_sha256(&file, bad).is_err());
    }

    #[test]
    fn updater_manifest_and_github_fallback_parsing() {
        use crate::services::updater::{parse_github_release_json, parse_manifest_json};

        let manifest = r#"{
          "version": "v2.0.0",
          "notes": "Big release",
          "published_at": "2026-12-27T00:00:00Z",
          "platforms": {
            "linux-x86_64-appimage": {
              "name": "XOLEN_2.0.0_amd64.AppImage",
              "url": "https://example.com/XOLEN_2.0.0_amd64.AppImage",
              "size": 12345,
              "sha256": "abcd"
            }
          }
        }"#;
        let parsed = parse_manifest_json(manifest, "1.9.0", "linux", "x86_64", "appimage").unwrap();
        assert!(parsed.update_available);
        assert_eq!(parsed.latest_version, "2.0.0");
        assert_eq!(parsed.source, "manifest");
        assert_eq!(parsed.asset.as_ref().unwrap().sha256.as_deref(), Some("abcd"));

        let gh = r#"{
          "tag_name": "v2.1.0",
          "body": "Notes here",
          "assets": [
            { "name": "XOLEN-2.1.0-setup-light.exe", "browser_download_url": "https://example.com/light.exe", "size": 5000 },
            { "name": "XOLEN-2.1.0-portable.zip", "browser_download_url": "https://example.com/portable.zip", "size": 4500 }
          ]
        }"#;
        let gh_res = parse_github_release_json(gh, "2.0.0", "windows", "x86_64", "windows-portable").unwrap();
        assert!(gh_res.update_available);
        assert_eq!(gh_res.source, "github-api");
        assert_eq!(gh_res.asset.as_ref().unwrap().name, "XOLEN-2.1.0-portable.zip");
    }

    #[test]
    fn updater_select_asset_per_platform() {
        use crate::services::updater::{select_asset_for_platform, UpdateAsset};

        let make = |name: &str| UpdateAsset {
            name: name.to_string(),
            url: format!("https://example.com/{name}"),
            size: 100,
            sha256: None,
            signature: None,
        };
        let assets = vec![
            make("XOLEN_1.0.0_amd64.AppImage"),
            make("XOLEN_1.0.0_amd64.deb"),
            make("XOLEN-1.0.0-1.x86_64.rpm"),
            make("XOLEN-1.0.0-setup-light.exe"),
            make("XOLEN-1.0.0-portable.zip"),
            make("XOLEN-1.0.0-arm64-devsigned.apk"),
            make("XOLEN-1.0.0-arm64.apk"),
        ];

        assert_eq!(
            select_asset_for_platform(&assets, "linux", "x86_64", "deb").unwrap().name,
            "XOLEN_1.0.0_amd64.deb"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "linux", "x86_64", "rpm").unwrap().name,
            "XOLEN-1.0.0-1.x86_64.rpm"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "linux", "x86_64", "appimage").unwrap().name,
            "XOLEN_1.0.0_amd64.AppImage"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "windows", "x86_64", "windows-installer").unwrap().name,
            "XOLEN-1.0.0-setup-light.exe"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "windows", "x86_64", "windows-portable").unwrap().name,
            "XOLEN-1.0.0-portable.zip"
        );
        assert_eq!(
            select_asset_for_platform(&assets, "android", "aarch64", "android-apk").unwrap().name,
            "XOLEN-1.0.0-arm64.apk"
        );
    }

    #[test]
    fn deduplicate_delete_uris_drops_duplicates_and_nested_children() {
        let uris = vec![
            "file:///tmp/project".to_string(),
            "file:///tmp/project/node_modules".to_string(),
            "file:///tmp/project/target/debug".to_string(),
            "file:///tmp/project2".to_string(),
            "file:///tmp/project".to_string(),
            "archive:///tmp/a.zip#inner".to_string(),
            "archive:///tmp/a.zip#inner".to_string(),
        ];
        let deduped = crate::vfs::deduplicate_delete_uris(&uris);
        assert_eq!(
            deduped,
            vec![
                "file:///tmp/project",
                "file:///tmp/project2",
                "archive:///tmp/a.zip#inner",
            ]
        );
    }
}
