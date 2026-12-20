// No console window on Windows for the normal app.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|a| a == "--self-test").unwrap_or(false) {
        std::process::exit(h_voice_lib::selftest::run(&args[2..]));
    }
    h_voice_lib::run();
}
