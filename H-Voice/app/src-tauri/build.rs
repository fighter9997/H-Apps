fn main() {
    // whisper.cpp's Metal code uses `@available(...)`, which needs
    // `___isPlatformVersionAtLeast` from clang's runtime library. Rust links
    // with `cc` without it, so add it here.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        if let Ok(out) = std::process::Command::new("clang")
            .arg("--print-resource-dir")
            .output()
        {
            let dir = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let lib = std::path::Path::new(&dir).join("lib").join("darwin");
            if lib.join("libclang_rt.osx.a").exists() {
                println!("cargo:rustc-link-search=native={}", lib.display());
                println!("cargo:rustc-link-lib=static=clang_rt.osx");
            } else {
                println!(
                    "cargo:warning=libclang_rt.osx.a not found in {}",
                    lib.display()
                );
            }
        }
    }
    tauri_build::build()
}
