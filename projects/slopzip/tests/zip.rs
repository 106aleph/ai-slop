//! Python の zipfile を、答え合わせの相手にする。
use slopzip::zip::{pack, read, Item};
use std::process::Command;

fn python(code: &str, path: &std::path::Path) -> String {
    let out = Command::new("python3").args(["-c", code]).arg(path).output().expect("python3 が要ります");
    assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

fn items() -> Vec<Item> {
    let item = |name: &str, data: &[u8], mode| Item { name: name.into(), data: data.to_vec(), time: 1_798_761_601, mode };
    vec![
        item("たぶん.txt", "念のため、もう一度確認します。\n".repeat(500).as_bytes(), 0o644),
        item("空.txt", b"", 0o600),
        item("道具/", b"", 0o755),
        item("道具/動かす.sh", b"#!/bin/sh\necho 1\n", 0o755),
    ]
}

#[test]
fn both_ways_with_python() {
    let path = std::env::temp_dir().join(format!("slopzip-{}.zip", std::process::id()));
    for level in [0, 1, 6, 9] {
        std::fs::write(&path, pack(&items(), level).unwrap()).unwrap();
        let said = python("import sys, zipfile\nz = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None\nfor i in z.infolist(): print(i.filename, len(z.read(i)), oct(i.external_attr >> 16), i.date_time[:3], i.compress_type)", &path);
        let method = if level == 0 { 0 } else { 8 };
        let size = items()[0].data.len();
        assert_eq!(said, format!("たぶん.txt {size} 0o100644 (2027, 1, 1) {method}\n空.txt 0 0o100600 (2027, 1, 1) 0\n道具/ 0 0o40755 (2027, 1, 1) 0\n道具/動かす.sh 17 0o100755 (2027, 1, 1) 0\n"));
    }
    python("import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:\n  z.writestr('a/卵.txt', '卵' * 9999); z.writestr('b', b'x'); z.comment = b'PK' * 99", &path);
    let data = std::fs::read(&path).unwrap();
    let found = read(&data).unwrap();
    assert_eq!(found.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["a/卵.txt", "b"]);
    assert_eq!(found[0].open(1 << 20).unwrap(), "卵".repeat(9999).as_bytes());
    assert!(found[0].open(100).is_err(), "膨らみすぎるものは断る");
    std::fs::remove_file(&path).unwrap();
}

#[test]
fn refuses_to_escape_and_never_falls_over() {
    for name in ["../外.txt", "/etc/passwd", "a/../../b", "a\\b", "C:x", "a//b", "..", "./a", ""] {
        let bad = pack(&[Item { name: name.into(), ..items()[0].clone() }], 6).unwrap();
        assert!(read(&bad).is_err(), "{name} を受け取った");
    }
    let good = pack(&items(), 6).unwrap();
    let want: Vec<_> = items().into_iter().map(|i| i.data).collect();
    let mut seed = 2687u64;
    let mut dice = |n: usize| {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) as usize % n
    };
    for _ in 0..20_000 {
        let mut bent = good.clone();
        bent[dice(good.len())] ^= 1 << dice(8);
        if dice(3) == 0 {
            bent.truncate(dice(good.len()));
        }
        // 読めたと言うなら、中身は元のまま
        for entry in read(&bent).unwrap_or_default() {
            if let Ok(data) = entry.open(1 << 20) {
                assert!(want.contains(&data), "壊れた中身を、読めたと言った");
            }
        }
    }
}
