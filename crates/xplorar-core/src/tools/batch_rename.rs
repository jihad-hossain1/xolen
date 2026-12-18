use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum CaseTransform {
    #[default]
    None,
    Lowercase,
    Uppercase,
    TitleCase,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BatchRenameRule {
    pub find: String,
    pub replace: String,
    pub use_regex: bool,
    pub case_sensitive: bool,
    pub prefix: String,
    pub suffix: String,
    pub add_counter: bool,
    pub counter_start: usize,
    pub counter_step: usize,
    pub counter_padding: usize,
    pub case_transform: CaseTransform,
    pub new_extension: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchRenamePreviewItem {
    pub source_path: String,
    pub old_name: String,
    pub new_name: String,
    pub target_path: String,
    pub conflict: Option<String>,
    pub unchanged: bool,
}

fn to_title_case(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut cap_next = true;
    for ch in s.chars() {
        if ch.is_alphanumeric() {
            if cap_next {
                for up in ch.to_uppercase() {
                    out.push(up);
                }
                cap_next = false;
            } else {
                for lo in ch.to_lowercase() {
                    out.push(lo);
                }
            }
        } else {
            out.push(ch);
            cap_next = true;
        }
    }
    out
}

fn transform_name(
    old_name: &str,
    index: usize,
    rule: &BatchRenameRule,
    compiled_regex: Option<&Regex>,
) -> String {
    let path = Path::new(old_name);
    let stem_orig = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| old_name.to_string());
    let ext_orig = path
        .extension()
        .map(|e| e.to_string_lossy().to_string());

    let mut stem = if !rule.find.is_empty() {
        if let Some(re) = compiled_regex {
            re.replace_all(&stem_orig, rule.replace.as_str()).to_string()
        } else if rule.case_sensitive {
            stem_orig.replace(&rule.find, &rule.replace)
        } else {
            let escaped = regex::escape(&rule.find);
            if let Ok(re) = Regex::new(&format!("(?i){escaped}")) {
                re.replace_all(&stem_orig, rule.replace.as_str()).to_string()
            } else {
                stem_orig.clone()
            }
        }
    } else {
        stem_orig
    };

    stem = format!("{}{}{}", rule.prefix, stem, rule.suffix);

    if rule.add_counter {
        let step = rule.counter_step.max(1);
        let num = rule.counter_start + index * step;
        let width = rule.counter_padding.max(1);
        stem = format!("{stem}{num:0width$}");
    }

    stem = match rule.case_transform {
        CaseTransform::None => stem,
        CaseTransform::Lowercase => stem.to_lowercase(),
        CaseTransform::Uppercase => stem.to_uppercase(),
        CaseTransform::TitleCase => to_title_case(&stem),
    };

    let final_ext = match &rule.new_extension {
        Some(ext) if !ext.trim().is_empty() => Some(ext.trim().trim_start_matches('.').to_string()),
        _ => ext_orig,
    };

    match final_ext {
        Some(ext) if !ext.is_empty() => format!("{stem}.{ext}"),
        _ => stem,
    }
}

pub fn preview_batch_rename(
    paths: &[String],
    rule: &BatchRenameRule,
) -> XplorarResult<Vec<BatchRenamePreviewItem>> {
    let compiled_regex = if rule.use_regex && !rule.find.is_empty() {
        let pat = if rule.case_sensitive {
            rule.find.clone()
        } else {
            format!("(?i){}", rule.find)
        };
        Some(Regex::new(&pat)?)
    } else {
        None
    };

    let mut seen_targets: HashSet<PathBuf> = HashSet::new();
    let source_set: HashSet<PathBuf> = paths.iter().map(PathBuf::from).collect();
    let mut results = Vec::with_capacity(paths.len());

    for (idx, raw) in paths.iter().enumerate() {
        let src = PathBuf::from(raw);
        let parent = src.parent().unwrap_or_else(|| Path::new("/"));
        let old_name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();

        let new_name = transform_name(&old_name, idx, rule, compiled_regex.as_ref());
        let target = parent.join(&new_name);
        let unchanged = old_name == new_name;

        let conflict = if new_name.trim().is_empty() || new_name.contains('/') {
            Some("Invalid filename".to_string())
        } else if !unchanged && !seen_targets.insert(target.clone()) {
            Some("Duplicate target name in batch".to_string())
        } else if !unchanged && target.exists() && !source_set.contains(&target) {
            Some("Target already exists on disk".to_string())
        } else {
            None
        };

        results.push(BatchRenamePreviewItem {
            source_path: raw.clone(),
            old_name,
            new_name,
            target_path: target.to_string_lossy().to_string(),
            conflict,
            unchanged,
        });
    }

    Ok(results)
}

pub fn apply_batch_rename(
    paths: &[String],
    rule: &BatchRenameRule,
) -> XplorarResult<usize> {
    let preview = preview_batch_rename(paths, rule)?;
    if let Some(bad) = preview.iter().find(|item| item.conflict.is_some()) {
        return Err(XplorarError::InvalidArgument(format!(
            "Cannot rename '{}': {}",
            bad.old_name,
            bad.conflict.as_deref().unwrap_or("conflict")
        )));
    }

    // Two-phase rename via temporary names avoids collisions when swapping names
    let to_rename: Vec<&BatchRenamePreviewItem> = preview
        .iter()
        .filter(|item| !item.unchanged)
        .collect();

    let mut temp_pairs: Vec<(PathBuf, PathBuf)> = Vec::with_capacity(to_rename.len());
    for item in &to_rename {
        let src = PathBuf::from(&item.source_path);
        let parent = src.parent().unwrap_or_else(|| Path::new("/"));
        let tmp = parent.join(format!(".xplorar_rename_{}", uuid::Uuid::new_v4()));
        fs::rename(&src, &tmp)?;
        temp_pairs.push((tmp, PathBuf::from(&item.target_path)));
    }

    for (tmp, dst) in temp_pairs {
        fs::rename(&tmp, &dst)?;
    }

    Ok(to_rename.len())
}
