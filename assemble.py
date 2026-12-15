"""Reproduce the standalone dashboard from a verified upstream release."""
import argparse
import hashlib
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
UPSTREAM = "https://github.com/router-for-me/Cli-Proxy-API-Management-Center"
VERSION = "v1.29.6"
SHA256 = "d3fdd62f5d33c3fd78fd0d40d14661671789381e67be424bb6280f6b1cc9521f"


def upstream(path):
    if path is None:
        raw = subprocess.check_output([
            "curl", "-fsSL", "--max-time", "90", "--proto", "=https",
            f"{UPSTREAM}/releases/download/{VERSION}/management.html",
        ])
    else:
        raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SHA256:
        raise SystemExit(f"Unexpected upstream file. Expected management.html from {VERSION}.")
    return raw.decode("utf-8")


def customize(panel):
    def patch(before, after):
        nonlocal panel
        if panel.count(before) != 1:
            raise ValueError(f"Expected one match for {before!r}")
        panel = panel.replace(before, after)

    # Keep the two languages supported by the quota labels.
    patch('Uc=Oc([`zh-CN`,`zh-TW`,`en`,`ru`,`vi`,`ko`,`tr`])', 'Uc=Oc([`en`,`zh-CN`])')
    patch(
        'fl.some(t=>e.startsWith(t))?`zh-TW`:e.startsWith(`zh`)?`zh-CN`:'
        'e.startsWith(`ru`)?`ru`:e.startsWith(`vi`)?`vi`:e.startsWith(`ko`)?`ko`:'
        'e.startsWith(`tr`)?`tr`:`en`',
        'e.startsWith(`zh`)?`zh-CN`:`en`',
    )
    # Remove both sidebar placements, leaving the Quick Start URL intact.
    patch('icon:K9.dashboard},..._e?[]:[ve]', 'icon:K9.dashboard}')
    patch('icon:K9.routing},..._e?[ve]:[]', 'icon:K9.routing}')
    patch(
        'let f=pg(),p=pg(.12),m=fg(),h=fg(),g=pg(),_=pg(),v=mg(c.total,a)',
        'let f=null,p=null,m=null,h=null,g=null,_=null,v=mg(c.total,a)',
    )

    # Pass the panel's normalized traffic and account data into the dashboard.
    patch(
        'providerKeyCounts:b,traffic:x,providers:S,credentials:C,refresh:v',
        'providerKeyCounts:b,traffic:x,providers:S,credentials:C,refresh:v,'
        'monitorFiles:h,monitorRefresh:g,monitorHost:t',
    )
    patch(
        'credentials:u,refresh:d}=Ox()',
        'credentials:u,refresh:d,monitorFiles:pmFiles,monitorRefresh:pmRefresh,monitorHost:pmHost}=Ox()',
    )
    patch('className:K.page,children:[', '''className:K.page,children:[
  V.jsx(ProxyMonitor,{traffic:c,counts:s,connected:a,files:pmFiles,refresh:pmRefresh,
    version:n,windowLabel:b,language:t.language,host:(pmHost||location.host).replace(/^https?:[/][/]/,"").split("/")[0],
    strategy:o?.routingStrategy,logging:!!o?.loggingToFile}),''')
    patch('className:K.section,ref:m,children:[', 'className:K.section+" pm-old-traffic",ref:m,children:[')

    def source(name):
        return (SRC / name).read_text(encoding="utf-8")

    patch("function aS(){", source("monitor.js") + "\n" + source("panel.js") + "\nfunction aS(){")
    blocks = [
        source("header.html").strip(),
        source("sidebar.html").strip(),
        '<style id="cpamc-monitor">\n' + source("monitor.css") + '\n</style>',
        source("hero.html").strip(),
        "</head>",
    ]
    patch("  </head>\n  <body>", "  " + "\n".join(blocks) + "\n  <body>")
    patch("  </body>\n</html>\n", "  " + source("logout.html").strip() + "\n</body>\n</html>\n")
    return panel.encode("utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--upstream", type=Path, help="Use a local upstream release instead of curl")
    parser.add_argument("--check", action="store_true", help="Compare without writing anything")
    args = parser.parse_args()
    data = customize(upstream(args.upstream))
    target = ROOT / "management.html"
    if args.check:
        if target.read_bytes() != data:
            raise SystemExit("management.html differs from the assembled dashboard")
    else:
        target.write_bytes(data)
    print(hashlib.sha256(data).hexdigest(), target.name)
