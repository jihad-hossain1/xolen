use std::path::Path;

use rusqlite::types::ValueRef;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SqliteTableInfo {
    pub name: String,
    pub kind: String,
    pub row_count: i64,
    pub sql: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SqlitePageResult {
    pub table: String,
    pub columns: Vec<String>,
    pub rows: Vec<Vec<String>>,
    pub total_rows: i64,
    pub offset: i64,
    pub limit: i64,
}

fn open_readonly(path: &Path) -> XplorarResult<Connection> {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| XplorarError::CommandFailed(format!("SQLite open failed: {e}")))
}

fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

pub fn list_tables(path: &Path) -> XplorarResult<Vec<SqliteTableInfo>> {
    let conn = open_readonly(path)?;
    let mut stmt = conn
        .prepare(
            "SELECT name, type, sql FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name",
        )
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;

    let raw_rows: Vec<(String, String, Option<String>)> = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        .filter_map(Result::ok)
        .collect();

    let mut tables = Vec::with_capacity(raw_rows.len());
    for (name, kind, sql) in raw_rows {
        let count_sql = format!("SELECT COUNT(*) FROM {}", quote_ident(&name));
        let row_count = conn
            .query_row(&count_sql, [], |r| r.get::<_, i64>(0))
            .unwrap_or(0);
        tables.push(SqliteTableInfo {
            name,
            kind,
            row_count,
            sql,
        });
    }
    Ok(tables)
}

pub fn query_table_page(
    path: &Path,
    table: &str,
    limit: i64,
    offset: i64,
) -> XplorarResult<SqlitePageResult> {
    let conn = open_readonly(path)?;
    let quoted = quote_ident(table);
    let safe_limit = limit.clamp(1, 500);
    let safe_offset = offset.max(0);

    let total_rows = conn
        .query_row(&format!("SELECT COUNT(*) FROM {quoted}"), [], |r| {
            r.get::<_, i64>(0)
        })
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;

    let query = format!("SELECT * FROM {quoted} LIMIT ?1 OFFSET ?2");
    let mut stmt = conn
        .prepare(&query)
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;

    let col_count = stmt.column_count();
    let columns: Vec<String> = (0..col_count)
        .map(|i| stmt.column_name(i).unwrap_or("?").to_string())
        .collect();

    let rows: Vec<Vec<String>> = stmt
        .query_map([safe_limit, safe_offset], |row| {
            let mut vals = Vec::with_capacity(col_count);
            for i in 0..col_count {
                let text = match row.get_ref(i)? {
                    ValueRef::Null => "NULL".to_string(),
                    ValueRef::Integer(v) => v.to_string(),
                    ValueRef::Real(v) => v.to_string(),
                    ValueRef::Text(bytes) => String::from_utf8_lossy(bytes).to_string(),
                    ValueRef::Blob(bytes) => format!("<BLOB {} bytes>", bytes.len()),
                };
                vals.push(text);
            }
            Ok(vals)
        })
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        .filter_map(Result::ok)
        .collect();

    Ok(SqlitePageResult {
        table: table.to_string(),
        columns,
        rows,
        total_rows,
        offset: safe_offset,
        limit: safe_limit,
    })
}
