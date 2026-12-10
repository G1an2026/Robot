/** Ilustração do escritório à noite, desenhada em SVG para não depender de imagem externa. */
export function NightOffice() {
  const windows: Array<{ x: number; y: number; on: boolean }> = [];
  let seed = 7;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const towers = [
    { x: 0, w: 180, h: 520 },
    { x: 200, w: 140, h: 380 },
    { x: 360, w: 220, h: 640 },
    { x: 600, w: 160, h: 450 },
    { x: 780, w: 240, h: 700 },
    { x: 1040, w: 150, h: 420 },
    { x: 1210, w: 230, h: 580 },
  ];
  for (const t of towers) {
    for (let y = 900 - t.h + 30; y < 880; y += 34) {
      for (let x = t.x + 16; x < t.x + t.w - 20; x += 28) {
        windows.push({ x, y, on: rand() > 0.72 });
      }
    }
  }
  return (
    <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#05070f" />
          <stop offset="1" stopColor="#141d35" />
        </linearGradient>
        <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.35" stopColor="#0a0e1a" stopOpacity="0" />
          <stop offset="1" stopColor="#0a0e1a" stopOpacity="0.96" />
        </linearGradient>
      </defs>
      <rect width="1440" height="900" fill="url(#sky)" />
      {towers.map((t) => (
        <rect key={t.x} x={t.x} y={900 - t.h} width={t.w} height={t.h} fill="#0c1222" stroke="#1b2540" />
      ))}
      {windows.map((w, i) => (
        <rect key={i} x={w.x} y={w.y} width="14" height="18" rx="1" fill={w.on ? "#f2b45c" : "#18223a"} opacity={w.on ? 0.55 : 1} />
      ))}
      <rect width="1440" height="900" fill="url(#fade)" />
    </svg>
  );
}
