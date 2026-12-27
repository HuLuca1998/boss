#!/usr/bin/env python3
"""Local signed release: build -> verify -> ZIP+SHA256 -> local catalog."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "BossAssistant"
CATALOG = Path.home() / "Library/Application Support/HeroBossAssistant/Releases"

def run(*args, capture=False, env=None):
    return subprocess.run(args, cwd=ROOT, check=True, text=True,
                          stdout=subprocess.PIPE if capture else None, env=env).stdout

def next_version(value):
    major, minor, patch = map(int, value.removeprefix("v").split("."))
    if patch < 9:
        return f"{major}.{minor}.{patch + 1}"
    if minor < 9:
        return f"{major}.{minor + 1}.0"
    return f"{major + 1}.0.0"

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", nargs="?", help="x.y.z; defaults to the committed VERSION")
    parser.add_argument("notes", nargs="?", type=Path)
    parser.add_argument("--prepare-only", action="store_true", help="Build and verify artifacts without publishing")
    args = parser.parse_args()
    committed = (APP / "VERSION").read_text().strip()
    version = args.version or committed
    if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", version):
        raise SystemExit("版本号必须为 x.y.z，不带 v")
    if version != committed:
        raise SystemExit("先修改并提交 BossAssistant/VERSION 和 BUILD_NUMBER，保证源码与安装包一致")
    if run("git", "status", "--porcelain", capture=True).strip():
        raise SystemExit("工作区有未提交改动，请先检查并提交")
    tag = "v" + version
    existing = run("git", "tag", "--list", tag, capture=True).strip()
    if existing and not args.prepare_only:
        raise SystemExit(f"{tag} 已存在，拒绝重复发布；如上次发布中断，请按发布文档恢复")
    tags = run("git", "tag", "--list", "v*", "--sort=-version:refname", capture=True).splitlines()
    if tags and version != next_version(tags[0]):
        print(f"提示：参考项目默认下一版为 {next_version(tags[0])}，本次使用已明确指定并提交的 {version}")
    notes = args.notes or ROOT / "docs" / "releases" / f"{version}.md"
    notes = notes.resolve()
    if not notes.is_file():
        raise SystemExit(f"缺少版本说明：{notes}")
    destination = CATALOG / version
    if not args.prepare_only and destination.exists():
        raise SystemExit("本地已有正式包，不覆盖已有版本")
    output = APP / "build" / "release" / version
    if output.exists():
        raise SystemExit(f"构建目录已存在：{output}；检查旧产物后移走再试")
    run("npm", "ci", "--prefer-offline", "--no-audit", "--no-fund", "--prefix", str(ROOT / "mcp"))
    run("npm", "test", "--prefix", str(ROOT / "mcp"))
    for test in ["party-runtime.cjs", "keyboard-runtime.cjs", "assistance-runtime.cjs", "location-runtime.cjs", "targeting-runtime.cjs", "exploration-runtime.cjs", "magic-stone-runtime.cjs", "magic-stone-actions.cjs", "exploration-plan.mjs"]:
        run("node", str(APP / "Tests" / test))
    with tempfile.TemporaryDirectory(prefix="boss-restart-tests-") as folder:
        location_tests = str(Path(folder) / "location-tests")
        run("swiftc", str(APP / "Sources/Models.swift"), str(APP / "Tests/HuntLocationTests.swift"), "-o", location_tests)
        run(location_tests)
        dummy_tests = str(Path(folder) / "dummy-tests")
        run("swiftc", str(APP / "Sources/Bridge.swift"), str(APP / "Sources/DummyAmbush.swift"), str(APP / "Tests/DummyAmbushTests.swift"), "-o", dummy_tests)
        run(dummy_tests)
        movement_tests = str(Path(folder) / "movement-input-tests")
        run("swiftc", str(APP / "Sources/MovementInput.swift"), str(APP / "Tests/MovementInputTests.swift"), "-o", movement_tests)
        run(movement_tests)
        tests = str(Path(folder) / "hunt-restart-tests")
        run("swiftc", str(APP / "Sources/HuntRestartSchedule.swift"), str(APP / "Tests/HuntRestartTests.swift"), "-o", tests)
        run(tests)
        recovery_tests = str(Path(folder) / "recovery-tests")
        run("swiftc", str(APP / "Sources/RecoveryPolicy.swift"), str(APP / "Sources/PopupRecord.swift"), str(APP / "Sources/RedPacketLedger.swift"), str(APP / "Tests/RecoveryPolicyTests.swift"), "-o", recovery_tests)
        run(recovery_tests)
    run("zsh", str(ROOT / "scripts/test-update.sh"))
    with tempfile.TemporaryDirectory(prefix="boss-cache-tests-") as folder:
        tests = str(Path(folder) / "game-cache-tests")
        run("swiftc", "-O", "-assert-config", "Debug", str(APP / "Sources/GameCachePolicy.swift"), str(APP / "Sources/GameInstallation.swift"), str(APP / "Tests/GameCachePolicyTests.swift"), "-o", tests)
        run(tests, str(APP / "Resources"))
        selection_tests = str(Path(folder) / "boss-selection-tests")
        run("swiftc", str(APP / "Sources/BossSelection.swift"), str(APP / "Tests/BossSelectionTests.swift"), "-o", selection_tests)
        run(selection_tests, str(APP / "Resources"))
    env = dict(os.environ, APP_OUT=str(output), APP_VERSION=version)
    run("zsh", str(APP / "build.sh"), env=env)
    run("zsh", str(ROOT / "scripts/test-update.sh"), "--installer", env=env)
    bundle = output / "首领助手.app"
    run(str(bundle / "Contents/Helpers/BossAssistantUpdater"), "verify", str(bundle), version)
    archive = output / f"BossAssistant-{version}-macos-arm64.zip"
    run("/usr/bin/ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(bundle), str(archive))
    run(str(bundle / "Contents/Helpers/BossAssistantUpdater"), "verify-archive", str(archive))
    digest = hashlib.sha256(archive.read_bytes()).hexdigest()
    checksum = archive.with_name(archive.name + ".sha256")
    checksum.write_text(f"{digest}  {archive.name}\n")
    print(f"已生成：{archive.name}\nSHA256：{digest}")
    if args.prepare_only:
        print("仅准备产物；未创建 tag、推送或发布")
        return
    CATALOG.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.TemporaryDirectory(dir=CATALOG, prefix=".staging-") as tmp:
        staged = Path(tmp) / version
        staged.mkdir(mode=0o700)
        for src in [archive, checksum]:
            shutil.copyfile(src, staged / src.name)
        shutil.copyfile(notes, staged / "notes.md")
        if hashlib.sha256((staged / archive.name).read_bytes()).hexdigest() != digest:
            raise SystemExit("发布包复制校验失败")
        unpacked = Path(tmp) / "unpacked"
        run("/usr/bin/ditto", "-xk", str(staged / archive.name), str(unpacked))
        installed = unpacked / "首领助手.app"
        run(str(bundle / "Contents/Helpers/BossAssistantUpdater"), "verify", str(installed), version)
        build = run("plutil", "-extract", "CFBundleVersion", "raw", str(installed / "Contents/Info.plist"), capture=True).strip()
        if build != (APP / "BUILD_NUMBER").read_text().strip():
            raise SystemExit("构建号不匹配")
        staged.rename(destination)
    run("git", "tag", "-a", tag, "-m", f"首领助手 {version} 本地正式版")
    print(f"本地发布完成：{destination}")

if __name__ == "__main__":
    main()
