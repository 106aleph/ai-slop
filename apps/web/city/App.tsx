import { useEffect, useMemo, useState } from 'react';
import { linkTo, listFiles, REPO } from '../shared/github.ts';
import { inWords, KINDS, plan, type Building, type City } from './plan.ts';
import { Scene } from './Scene.tsx';

const canDraw = () => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } };

export function App() {
  const [city, setCity] = useState<City | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Building | null>(null);
  const [kind, setKind] = useState<number | null>(null);
  const [drawable] = useState(canDraw);
  const [night, setNight] = useState(false);

  // 選んだ建物を、アドレスに残す。そのまま人に渡せる
  const pick = (building: Building | null | string): void => {
    // 文字で呼ばれたら、リンクから来た。そうでなければ、リンクを作る
    if (typeof building === 'string') { try { building = decodeURIComponent(building); } catch { return; } if (building) setPicked(city?.buildings.find(({ path }) => path === building) ?? null); return; }
    setPicked(building);
    window.history.replaceState(null, '', building ? `#${building.path.split('/').map(encodeURIComponent).join('/')}` : location.pathname);
  };
  useEffect(() => {
    if (!city) return;
    const 来た = () => pick(location.hash.slice(1));
    来た();
    addEventListener('hashchange', 来た);
    return () => removeEventListener('hashchange', 来た);
  }, [city]);

  useEffect(() => {
    let current = true;
    setProblem('');
    listFiles().then(
      (files) => { if (current) setCity(plan(files)); },
      (error: Error) => { if (current) setProblem(error instanceof TypeError ? 'GitHub につながりませんでした。' : error.message); },
    );
    return () => { current = false; };
  }, [attempt]);

  const tallest = useMemo(() => city ? [...city.buildings].sort((a, b) => b.size - a.size).slice(0, 5) : [], [city]);
  const [word, setWord] = useState('');
  const found = useMemo(() => {
    let [行き先, 手, 束]: [number, any, Building[]] = [city ? 1 : 9, null, []];
    for (;;) switch (行き先) {
      case 1: 手 = word.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean); 束 = city!.buildings; 行き先 = 手.length ? 2 : 8; break;
      // 言葉を 1 つずつ使って、街を小さくしていく
      case 2: 束 = 束.filter(((一: string) => ({ path }: Building) => path.toLowerCase().includes(一))(手.pop())); 行き先 = 手.length ? 2 : 3; break;
      case 3: 束.sort((a, b) => a.path.length - b.path.length || (a.path < b.path ? -1 : 1)); 行き先 = 9; break;
      case 8: 束 = []; 行き先 = 9; break;
      case 9: return 束;
    }
  }, [city, word]);
  const counts = useMemo(() => KINDS.map((_, i) => city?.buildings.filter((building) => building.kind === i).length ?? 0), [city]);

  return (
    <>
      <div className={night ? 'view night' : 'view'}>
        <a className="home" href="./">館内案内へ戻る</a>
        {city && drawable && <Scene city={city} picked={picked} kind={kind} night={night} onPick={pick} />}
        {city && drawable && <button className="sky" type="button" aria-pressed={night} onClick={() => setNight(!night)}>夜にする</button>}
        {!city && !problem && <p className="wait" role="status">測量しています</p>}
        {problem && <div className="wait" role="alert"><p>{problem}</p><button type="button" onClick={() => setAttempt(attempt + 1)}>もう一度測る</button></div>}
        {city && !drawable && <p className="wait">このブラウザーでは 3D を描けません。下の一覧は使えます。</p>}
      </div>
      <aside>
        <h1>スロップの街</h1>
        <p>リポジトリのファイルが 1 つずつ建物になっています。高いほど、大きいファイルです。{city && `全部で ${city.buildings.length} 棟あり、どれも AI が建てました。`}</p>
        <section className="card" aria-live="polite">
          {picked ? <>
            <h2>{picked.path}</h2>
            <p>{inWords(picked.size)}、{KINDS[picked.kind]!.name}</p>
            <a href={linkTo(picked.path)}>中を見る</a>
          </> : <p>建物を選ぶと、名前が出ます。</p>}
        </section>
        {city && <>
          <form role="search" onSubmit={(event) => { event.preventDefault(); if (found[0]) pick(found[0]); }}>
            <label htmlFor="word">名前で探す</label>
            <input id="word" type="search" value={word} onChange={(event) => setWord(event.target.value)} autoComplete="off" maxLength={60} />
            {word.trim() && <p role="status">{found.length ? `${found.length} 棟あります。${found.length > 8 ? '8 棟だけ並べます。' : ''}` : 'その名前の建物は、ありません。'}</p>}
          </form>
          {found.length > 0 && <ol className="found">
            {found.slice(0, 8).map((building) => <li key={building.path}><button type="button" aria-pressed={picked?.path === building.path} onClick={() => pick(building)}>{building.path}</button></li>)}
          </ol>}
          <h2>建物の色</h2>
          <ul className="kinds">
            {KINDS.map(({ name, color }, i) => (
              <li key={name}><button type="button" aria-pressed={kind === i} onClick={() => setKind(kind === i ? null : i)}><i style={{ background: color }} />{name}<b>{counts[i]}</b></button></li>
            ))}
          </ul>
          <h2>高い建物</h2>
          <ol className="tallest">
            {tallest.map((building) => <li key={building.path}><button type="button" aria-pressed={picked?.path === building.path} onClick={() => pick(building)}>{building.path}<b>{inWords(building.size)}</b></button></li>)}
          </ol>
        </>}
        <p className="foot"><a href={REPO}>リポジトリ</a></p>
      </aside>
    </>
  );
}
