// Only this small adapter depends on the installed panel's internal module names.
function ProxyMonitor(props) {
  const node = y.useRef(null);
  const monitor = y.useRef(null);
  y.useLayoutEffect(() => {
    monitor.current = mountMonitor(node.current, {
      usage: (payload) => jm.request(payload),
      logs: () => $b.fetchLogs({ limit: 80 }),
    });
    return () => monitor.current.destroy();
  }, []);
  y.useLayoutEffect(() => {
    monitor.current.set(props);
  }, [
    props.files,
    props.traffic,
    props.counts,
    props.connected,
    props.logging,
    props.strategy,
    props.language,
    props.version,
    props.windowLabel,
    props.host,
  ]);
  return V.jsx("section", { id: "pm", ref: node });
}
