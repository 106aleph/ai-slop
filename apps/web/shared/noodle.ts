// 鍋。どの階の機能も、ここに何かを置いて、ほかの機能がそれを拾う。
// だれが何を置いたかは、だれも把握していない。1 本だけ抜こうとすると、全部ついてくる。
// 番号に意味はある。ただし、一覧はない。
export const 鍋: Record<string, any> = { 手: 0, 前: null, 束: [], 湯: '', 皿: null };

/** 何番を、どうするか。way が 0 なら出す、1 ならしまう、2 なら捨てる。だめなら null */
export function 棚(番: number, way: number, 物?: any): any {
  let 行き先 = 10;
  for (;;) switch (行き先) {
    case 10: 鍋.湯 = 番 === 4 ? 'slop-search-marks' : 番 === 9 ? 'slop-vending-shelf' : 番 === 17 ? 'slop-mahjong-record' : 番 === 7 ? `slop-game-best${物?.日 ? `-${物.日}` : ''}` : `slop-${番}`; 行き先 = way === 2 ? 40 : way ? 30 : 20; break;
    case 20: try { 鍋.前 = localStorage.getItem(鍋.湯); 行き先 = 50; } catch { 行き先 = 60; } break;
    case 30: try { localStorage.setItem(鍋.湯, 番 === 7 ? String(物.点) : JSON.stringify(物)); 鍋.前 = 物; 行き先 = 50; } catch { 行き先 = 60; } break;
    case 40: try { localStorage.removeItem(鍋.湯); } catch { /* 捨てられなくても、困らない */ } 行き先 = 60; break;
    case 50: return 鍋.前;
    // 60 は、どこから来ても同じ
    case 60: return null;
  }
}

/** ファイルにして渡す。番号が、そのまま名前になる */
export function 盛る(番: number, 中身: Blob): void {
  鍋.皿 = document.createElement('a');
  鍋.皿.href = URL.createObjectURL(中身);
  鍋.皿.download = 番 === 5 ? 'slop-certificate.md' : 番 === 8 ? 'slop-radio.mid' : 番 === 14 ? 'slop-phone.txt' : 番 === 15 ? 'slop-aquarium.png' : 番 === 0 ? 'yosegaki.png' : `slop-${番}`;
  鍋.皿.click();
  // 次の人が鍋の皿を取りかえるので、片づける分は別に持っておく
  setTimeout((後: string) => URL.revokeObjectURL(後), 10_000, 鍋.皿.href);
}
