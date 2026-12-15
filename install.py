"""Install the checked-in dashboard or restore the previous panel."""
import argparse
import os
from pathlib import Path
import stat
import tempfile

PANEL = Path(__file__).resolve().with_name("management.html")


def install(directory, restore=False):
    if not directory.is_dir():
        raise SystemExit(f"Expected an existing static directory: {directory}")
    target = directory / "management.html"
    backup = directory / "management.before-dashboard.html"
    if target.resolve() == PANEL or target.is_symlink() or backup.is_symlink():
        raise SystemExit("Choose the proxy's static directory, with regular panel files.")
    if restore and not backup.is_file():
        raise SystemExit(f"Missing backup: {backup}")
    data = (backup if restore else PANEL).read_bytes()
    if target.is_file() and target.read_bytes() == data:
        print(f"Already up to date: {target}")
        return
    mode = stat.S_IMODE(target.stat().st_mode) if target.exists() else 0o644
    if not restore and target.exists() and not backup.exists():
        with backup.open("xb") as handle:
            handle.write(target.read_bytes())
        print(f"Saved original panel: {backup}")
    with tempfile.NamedTemporaryFile(dir=directory, delete=False) as temp:
        path = Path(temp.name)
        try:
            temp.write(data)
            temp.close()
            path.chmod(mode)
            os.replace(path, target)
        finally:
            path.unlink(missing_ok=True)
    print("Restored" if restore else "Installed", target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="CLIProxyAPI static directory")
    parser.add_argument("--restore", action="store_true", help="Restore the original backup")
    args = parser.parse_args()
    install(args.directory, args.restore)
