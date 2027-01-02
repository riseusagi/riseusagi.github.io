// インスタンス描画のデータを GPU へ送る。使っている n 個ぶんだけ、しかも前に送った中身から変わったときだけ
// （止まっている車・服や塗装の色など、毎フレーム同じ物を送り直さない）
export function upload(a, n) {
  const L = n * a.itemSize, A = a.array; let S = a._sent;
  if (S && S.length >= L && a._sentN >= L) { let i = 0; while (i < L && S[i] === A[i]) i++; if (i === L) return; }
  if (!S || S.length < L) S = a._sent = new A.constructor(Math.min(A.length, Math.max(L, 64) * 2));
  for (let i = 0; i < L; i++) S[i] = A[i];
  a._sentN = L; a.clearUpdateRanges(); a.addUpdateRange(0, L); a.needsUpdate = true;
}
