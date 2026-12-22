import { useEffect, useRef, useState } from 'react';
import { Game } from '../game/Game';
import { SPELLS } from '../spells/spells';
import { PanelEnd, SpellIcon } from './icons';
import { setHud, useHud } from './store';

declare global { interface Window { __game?: Game } }

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  useEffect(() => {
    let g: Game;
    try { g = new Game(canvas.current!); } catch {
      setHud({ error: 'This browser couldn’t start WebGL 2. Turn on hardware acceleration, then reload the page.' });
      return;
    }
    g.input.onToggleHelp = () => g.toggleHelp(); g.input.onMute = () => g.toggleMute(); g.input.onQuality = () => g.toggleQuality();
    window.__game = g;
    // let the loading screen paint before the heavy build
    const id = setTimeout(() => {
      g.init().then(() => { setGame(g); if (!location.hash.includes('manual')) requestAnimationFrame(g.frame); })
        .catch((e) => { console.error(e); setHud({ error: 'The ruins failed to load. Reload the page to try again.' }); });
    }, 60);
    return () => clearTimeout(id);
  }, []);
  return (
    <>
      <canvas ref={canvas} aria-label="Ruinsong game view" />
      <Hud game={game} />
    </>
  );
}

const KEYS: [string, string][] = [
  ['W A S D', 'Move'], ['Space', 'Jump'], ['Shift', 'Dash, hold to sprint'], ['Mouse', 'Aim'], ['Left click', 'Cast spell'],
  ['1 to 6', 'Choose spell, again to cast'], ['Right click or Q', 'Lock on'], ['R', 'Rebuild and respawn'], ['H', 'Hide controls'],
];

function Hud({ game }: { game: Game | null }) {
  const h = useHud();
  if (h.error) return <div className="veil"><p className="error" role="alert">{h.error}</p></div>;
  if (h.phase === 'loading') return <div className="veil"><p className="loading">Raising the ruins</p></div>;
  if (h.phase === 'title') return (
    <div className="title">
      <h1>Ruinsong</h1>
      <p>Six spells, one floating island, {h.total} ancient stones and {h.foes} monsters who think they own them.</p>
      <button className="enter" onClick={() => game?.start()} autoFocus>Enter the ruins</button>
      {h.touch ? <p className="touchnote">Drag on the left to move and on the right to aim.</p> : <Keys />}
    </div>
  );
  const tier = h.combo >= 120 ? 'Cataclysm' : h.combo >= 60 ? 'Landslide' : h.combo >= 25 ? 'Collapse' : 'Crumble';
  return (
    <div className={'hud' + (h.focus ? ' focus' : '')}>
      {h.lock
        ? <div className="lock" style={{ left: `${h.lock.x * 100}%`, top: `${h.lock.y * 100}%` }}>
            <svg viewBox="-50 -50 100 100" aria-hidden="true"><path d="M0-40 40 0 0 40-40 0Z" /><path className="tick" d="M0-49v14M0 49V35M49 0H35M-49 0h14" /></svg>
            <span>{h.lock.name}<b>{Math.round(h.lock.left * 100)}%</b></span>
          </div>
        : <svg className="reticle" viewBox="-25 -25 50 50" aria-hidden="true"><circle r="15.5" /><circle className="dot" r="1.6" /><path d="M0-21v11M0 21V10M-21 0h11M21 0H10" /></svg>}

      <div className="tally">
        <strong>{h.felled} of {h.total} stones felled</strong>
        <strong>{h.slain} of {h.foes} monsters defeated</strong>
        <em>{h.mending ? 'The ruins are mending' : h.touch ? 'Tap Rebuild to restore everything' : 'Press R to rebuild ruins and revive monsters'}</em>
      </div>

      {h.combo > 2 && (
        <div className="combo" style={{ opacity: Math.min(1, h.comboLeft * 3) }}>
          <strong key={h.combo}>{h.combo}</strong><span>{tier}</span><i style={{ transform: `scaleX(${h.comboLeft})` }} />
        </div>
      )}

      <nav className="tools" aria-label="Settings">
        <button onClick={() => game?.toggleQuality()} title="Graphics quality (G)">{h.quality === 'high' ? 'High' : 'Performance'}</button>
        <button onClick={() => game?.toggleMute()} title="Sound (M)">{h.muted ? 'Sound Off' : 'Sound On'}</button>
        {!h.touch && <button onClick={() => game?.toggleHelp()} title="Controls (H)">Controls</button>}
        <output>{h.fps} fps</output>
      </nav>
      {h.help && !h.touch && <Keys />}
      {!h.captured && !h.touch && <p className="resume">Click the world to aim</p>}

      <div className="bar">
        <p className="spellname" key={h.sel}>
          <b>{SPELLS[h.sel].name}</b>
          <svg viewBox="-200 -7 400 14" aria-hidden="true"><defs><linearGradient id="fade" gradientUnits="userSpaceOnUse" x1="-200" x2="200" y1="0" y2="0"><stop offset="0" stopColor="#f3dfa4" stopOpacity="0" /><stop offset=".3" stopColor="#f3dfa4" /><stop offset=".7" stopColor="#f3dfa4" /><stop offset="1" stopColor="#f3dfa4" stopOpacity="0" /></linearGradient></defs>
            <path d="M-200-3H200V-1.700H-200Z" fill="url(#fade)" /><path d="M-20-2.500-6 0-9-2.500-2 5 0-3 2 5 9-2.500 6 0 20-2.500 9 2 0 8-9 2Z" fill="#fbeebf" stroke="#5e4a30" strokeWidth=".5" /></svg>
          <span>{SPELLS[h.sel].hint}</span>
        </p>
        <div className="panel">
          <PanelEnd /><PanelEnd flip />
          <div className="slots">
            {SPELLS.map((s, i) => (
              <button key={s.name} className={'slot' + (i === h.sel ? ' on' : '') + (h.mp < s.mp ? ' poor' : '')} style={{ '--cd': `${h.cd[i] * 360}deg` } as React.CSSProperties}
                onClick={() => { game?.select(i); (document.activeElement as HTMLElement)?.blur(); }} title={`${s.name}, ${s.mp} MP`} aria-label={`${s.name}, ${s.mp} MP`} aria-pressed={i === h.sel}>
                <span className="art"><SpellIcon i={i} /></span><kbd>{i + 1}</kbd><span className="name">{s.name}</span>
              </button>
            ))}
          </div>
          <div className={'mp' + (h.deny % 2 ? ' d1' : h.deny ? ' d2' : '')}><i><span><b style={{ width: `${h.mp}%` }} /></span></i><em>{Math.floor(h.mp)} MP / 100 MP</em></div>
        </div>
      </div>

      {h.touch && (
        <div className="touch">
          <button className="big" onTouchStart={() => { if (game) game.input.cast = true; }}>Cast</button>
          <button onTouchStart={() => { if (game) game.input.jump = true; }}>Jump</button>
          <button onTouchStart={() => { if (game) game.input.dash = game.input.sprint = true; }}>Dash</button>
          <button onTouchStart={() => { if (game) game.input.focusTap = true; }}>Lock</button>
          <button onTouchStart={() => { if (game) game.input.rebuild = true; }}>Rebuild</button>
        </div>
      )}
    </div>
  );
}

function Keys() {
  return <dl className="keys">{KEYS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
