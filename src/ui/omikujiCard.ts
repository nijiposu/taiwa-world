import { assetUrl, worldAssets } from '../config/assets';
import { dateLabel, load, wrap } from './recordCard';

/**
 * 鳥居のおみくじを、記念に持ち帰れる縦長の画像（1080×1350）にする。
 * 上に未来と鳥居の絵、下におみくじの紙。LINE で渡しやすい大きさ。
 */
export async function renderOmikujiCard(o: { name: string; fortune: string; word: string; at: number; label?: string; color?: string }): Promise<Blob | null> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  try {
    await Promise.all([document.fonts.load('48px "Zen Old Mincho"'), document.fonts.load('28px "Zen Kaku Gothic New"')]);
  } catch {
    /* 字体が読めなくても描く */
  }
  const serif = '"Zen Old Mincho", "Hiragino Mincho ProN", serif';
  const sans = '"Zen Kaku Gothic New", "Hiragino Sans", sans-serif';

  // 背景：夕焼けの夜
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a1240');
  g.addColorStop(1, '#0d0712');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 上：鳥居と未来（絵の右半分を切り出す）
  const src = worldAssets.torii.scenes?.gate;
  const img = src ? await load(assetUrl(src)) : null;
  const top = 600;
  if (img) {
    const sx = img.width * 0.47;
    const sw = img.width - sx;
    const sh = sw * (top / W);
    // 未来の顔から袴までが入るように
    const sy = Math.min(img.height * 0.3, Math.max(0, img.height - sh));
    ctx.drawImage(img, sx, sy, sw, Math.min(sh, img.height), 0, 0, W, top);
    const fade = ctx.createLinearGradient(0, top - 160, 0, top);
    fade.addColorStop(0, 'rgba(13,7,18,0)');
    fade.addColorStop(1, 'rgba(13,7,18,1)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, top - 160, W, 160);
  }

  // 下：おみくじの紙
  const px = 120;
  const py = 520;
  const pw = W - px * 2;
  const ph = 720;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 40;
  const paper = ctx.createLinearGradient(0, py, 0, py + ph);
  paper.addColorStop(0, '#fbf4e4');
  paper.addColorStop(1, '#efdfbd');
  ctx.fillStyle = paper;
  ctx.fillRect(px, py, pw, ph);
  ctx.restore();
  ctx.strokeStyle = '#b2271d';
  ctx.lineWidth = 3;
  ctx.strokeRect(px + 22, py + 22, pw - 44, ph - 44);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8a6a50';
  ctx.font = `26px ${sans}`;
  ctx.fillText(o.label ?? 'ほどきへの鳥居　おみくじ', W / 2, py + 90);

  ctx.fillStyle = o.color ?? '#b2271d';
  ctx.font = `${o.fortune.length > 4 ? 84 : 110}px ${serif}`;
  ctx.fillText(o.fortune, W / 2, py + 230);

  ctx.fillStyle = '#3d2316';
  ctx.font = `38px ${serif}`;
  const lines = wrap(ctx, o.word, pw - 160, 5);
  lines.forEach((l, i) => ctx.fillText(l, W / 2, py + 340 + i * 64));

  ctx.fillStyle = '#8a6a50';
  ctx.font = `26px ${serif}`;
  ctx.fillText('── 奏音のことばより', W / 2, py + ph - 110);
  ctx.font = `24px ${sans}`;
  ctx.fillText(`${o.name}さんへ　${dateLabel(o.at)}`, W / 2, py + ph - 60);

  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/png'));
}

/** スマホでは共有シート（LINE に送れる）、それ以外は保存 */
export async function shareOrDownload(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try {
      await nav.share({ files: [file] });
      return;
    } catch (e) {
      // 共有シートを閉じただけなら、何もしない
      if ((e as Error).name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
