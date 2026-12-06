# 对手走位预测网络：TF -> H1 tanh -> H2 tanh -> 10 softmax，软标签交叉熵（标签按各机动的误差 exp(-d/tau)）
import sys, json, numpy as np
files = sys.argv[1].split(','); out = sys.argv[2]
H1 = int(sys.argv[3]) if len(sys.argv) > 3 else 32; H2 = int(sys.argv[4]) if len(sys.argv) > 4 else 24
EPOCHS = int(sys.argv[5]) if len(sys.argv) > 5 else 20; TAU = float(sys.argv[6]) if len(sys.argv) > 6 else 8
X, D, O = [], [], []
for fn in files:
    for line in open(fn):
        r = json.loads(line); X.append(r['f']); D.append(r['d']); O.append(r.get('opp', ''))
X = np.array(X); D = np.array(D); O = np.array(O)
Q = np.exp(-(D - D.min(1, keepdims=True)) / TAU); Q /= Q.sum(1, keepdims=True)
n, NF = X.shape; NO = D.shape[1]
rng = np.random.default_rng(2)
blk = np.arange(n) // 3000; vb = rng.random(blk.max() + 1) < 0.1; va = vb[blk]
Xt, Qt, Xv, Qv = X[~va], Q[~va], X[va], Q[va]
print('rows', n, 'feat', NF, 'val', va.sum())
def init(a, b): return rng.normal(0, 1 / np.sqrt(a), (b, a))
P = [init(NF, H1), np.zeros(H1), init(H1, H2), np.zeros(H2), init(H2, NO) * 0.3, np.zeros(NO)]
M = [np.zeros_like(p) for p in P]; V = [np.zeros_like(p) for p in P]
def fwd(Xb):
    a1 = np.tanh(Xb @ P[0].T + P[1]); a2 = np.tanh(a1 @ P[2].T + P[3]); z = a2 @ P[4].T + P[5]
    z = z - z.max(1, keepdims=True); p = np.exp(z); p /= p.sum(1, keepdims=True); return a1, a2, p
def ce(Xb, Qb): _, _, p = fwd(Xb); return -np.mean(np.sum(Qb * np.log(p + 1e-9), 1))
base = -np.mean(np.sum(Qv * np.log(Qt.mean(0) + 1e-9), 1)); ent = -np.mean(np.sum(Qv * np.log(Qv + 1e-12), 1))
print(f'prior CE {base:.4f}  target entropy {ent:.4f}')
lr, B, t = 2e-3, 512, 0
for ep in range(EPOCHS):
    idx = rng.permutation(len(Xt))
    for s in range(0, len(idx), B):
        j = idx[s:s + B]; Xb, Qb = Xt[j], Qt[j]
        a1, a2, p = fwd(Xb); g = (p - Qb) / len(j)
        g4 = g.T @ a2; g5 = g.sum(0); d2 = (g @ P[4]) * (1 - a2 ** 2); g2 = d2.T @ a1; g3 = d2.sum(0)
        d1 = (d2 @ P[2]) * (1 - a1 ** 2); g0 = d1.T @ Xb; g1 = d1.sum(0)
        G = [g0 + 1e-5 * P[0], g1, g2 + 1e-5 * P[2], g3, g4 + 1e-5 * P[4], g5]; t += 1
        for i in range(6):
            M[i] = 0.9 * M[i] + 0.1 * G[i]; V[i] = 0.999 * V[i] + 0.001 * G[i] ** 2
            P[i] -= lr * (M[i] / (1 - 0.9 ** t)) / (np.sqrt(V[i] / (1 - 0.999 ** t)) + 1e-8)
    if ep % 4 == 3 or ep == EPOCHS - 1:
        _, _, pv = fwd(Xv); top = np.mean(pv.argmax(1) == Qv.argmax(1))
        print(f'ep {ep} train {ce(Xt[:60000], Qt[:60000]):.4f} val {ce(Xv, Qv):.4f} top1 {top:.3f}')
for o in sorted(set(O[va])):
    k = O[va] == o; _, _, pv = fwd(Xv[k]); print('  vs', o, 'val CE', round(-np.mean(np.sum(Qv[k] * np.log(pv + 1e-9), 1)), 4), 'top1', round(np.mean(pv.argmax(1) == Qv[k].argmax(1)), 3))
r = lambda a: [float(f'{x:.5g}') for x in np.ravel(a)]
net = {'h1': H1, 'h2': H2, 'no': NO, 'w1': r(P[0]), 'b1': r(P[1]), 'w2': r(P[2]), 'b2': r(P[3]), 'w3': r(P[4]), 'b3': r(P[5])}
s = json.dumps(net, separators=(',', ':')); open(out, 'w').write(s); print('saved', out, len(s), 'bytes, params', sum(p.size for p in P))
