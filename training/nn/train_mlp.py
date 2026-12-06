# 训练价值网络：NF -> H1 tanh -> H2 tanh -> 1 logit，BCE，Adam。纯 numpy。
import sys, json, numpy as np
files = sys.argv[1].split(','); out = sys.argv[2]
H1 = int(sys.argv[3]) if len(sys.argv) > 3 else 32; H2 = int(sys.argv[4]) if len(sys.argv) > 4 else 16
EPOCHS = int(sys.argv[5]) if len(sys.argv) > 5 else 30
X, Y, K = [], [], []
for fn in files:
    for line in open(fn):
        r = json.loads(line); X.append(r['f']); Y.append(r['y']); K.append(r.get('k', 0))
X = np.array(X, dtype=np.float64); Y = np.array(Y, dtype=np.float64); K = np.array(K)
n, NF = X.shape
rng = np.random.default_rng(1)
# 按连续块切验证集（同一局的局面挨在一起，减少泄漏）
blk = np.arange(n) // 2000; vb = rng.random(blk.max() + 1) < 0.1; va = vb[blk]
Xt, Yt, Xv, Yv = X[~va], Y[~va], X[va], Y[va]
print('rows', n, 'train', len(Xt), 'val', len(Xv), 'pos rate', Y.mean())
def init(a, b): return rng.normal(0, 1 / np.sqrt(a), (b, a))
W1, b1 = init(NF, H1), np.zeros(H1); W2, b2 = init(H1, H2), np.zeros(H2); W3, b3 = rng.normal(0, 0.1, H2), 0.0
params = [W1, b1, W2, b2, W3, np.array([b3])]
m = [np.zeros_like(p) for p in params]; v = [np.zeros_like(p) for p in params]
def fwd(Xb):
    a1 = np.tanh(Xb @ W1.T + b1); a2 = np.tanh(a1 @ W2.T + b2); z = a2 @ W3 + params[5][0]
    return a1, a2, z
def loss(Xb, Yb):
    _, _, z = fwd(Xb); p = 1 / (1 + np.exp(-z)); p = np.clip(p, 1e-7, 1 - 1e-7)
    return -np.mean(Yb * np.log(p) + (1 - Yb) * np.log(1 - p))
lr, B, t = 2e-3, 512, 0
print('init val', loss(Xv, Yv))
for ep in range(EPOCHS):
    idx = rng.permutation(len(Xt))
    for s in range(0, len(idx), B):
        j = idx[s:s + B]; Xb, Yb = Xt[j], Yt[j]
        a1, a2, z = fwd(Xb); p = 1 / (1 + np.exp(-z)); g = (p - Yb) / len(j)
        gW3 = a2.T @ g; gb3 = g.sum()
        d2 = np.outer(g, W3) * (1 - a2 ** 2); gW2 = d2.T @ a1; gb2 = d2.sum(0)
        d1 = (d2 @ W2) * (1 - a1 ** 2); gW1 = d1.T @ Xb; gb1 = d1.sum(0)
        grads = [gW1 + 1e-5 * W1, gb1, gW2 + 1e-5 * W2, gb2, gW3 + 1e-5 * W3, np.array([gb3])]
        t += 1
        for i, (p_, g_) in enumerate(zip(params, grads)):
            m[i] = 0.9 * m[i] + 0.1 * g_; v[i] = 0.999 * v[i] + 0.001 * g_ ** 2
            p_ -= lr * (m[i] / (1 - 0.9 ** t)) / (np.sqrt(v[i] / (1 - 0.999 ** t)) + 1e-8)
    if ep % 5 == 4 or ep == EPOCHS - 1:
        _, _, z = fwd(Xv); acc = np.mean(((z > 0) == (Yv > 0.5))[Yv != 0.5])
        print(f'ep {ep} train {loss(Xt[:50000], Yt[:50000]):.4f} val {loss(Xv, Yv):.4f} acc {acc:.3f}')
r = lambda a: [float(f'{x:.5g}') for x in np.ravel(a)]
net = {'h1': H1, 'h2': H2, 'w1': r(W1), 'b1': r(b1), 'w2': r(W2), 'b2': r(b2), 'w3': r(W3), 'b3': float(f'{params[5][0]:.5g}')}
s = json.dumps(net, separators=(',', ':')); open(out, 'w').write(s); print('saved', out, len(s), 'bytes', 'params', W1.size + W2.size + W3.size + H1 + H2 + 1)
