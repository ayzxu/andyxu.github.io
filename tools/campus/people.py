#!/usr/bin/env python3
"""people — the students on campus, built from MakeHuman's open assets (all CC0).

MakeHuman (makehumancommunity.org) is an open-source generator of human
figures: a base mesh with morph targets for sex, age, weight and muscle, a
skeleton with skin weights, and libraries of clothes, shoes and hair that fit
onto any body made from it. Everything used here is released under CC0.

This builds a handful of outfits (a man or a woman, a top and bottom or a
one-piece, shoes, hair, eyebrows, eyes) and bakes them for the crowd:

  * the body is morphed to a young adult, and a "heavier" morph kept as a
    per-vertex delta, so each person can be thinner or heavier;
  * the low-poly body proxy, clothes and hair are fitted to it the way
    MakeHuman fits them (each vertex a weighted sum of three base vertices
    plus an offset), and body under the clothes is removed;
  * the 163-bone skin weights are folded onto the 14 joints the crowd poses
    (body, head, thighs, shins, feet, upper arms, forearms, hands);
  * arms and legs are straightened to hang straight down, the crowd's rest
    pose, so a joint's turn in the crowd is a turn of the mesh about it;
  * clothes and hair textures become brightness only (each person colours
    them), the skin keeps its relative tones, shoes and eyes keep theirs,
    all packed in one atlas;
  * lighter versions of each, for people further away (the nearest keeps
    every triangle: simplifying layered clothes pushes inner layers
    through outer ones).

Output: public/campus/people.bin.gz (meshes, skeleton measurements) and
public/campus/people.webp (the texture atlas). Sources are downloaded to
tools/campus/cache/makehuman. The meshes are packed smaller, losing nothing,
by people-pack.mjs, which needs Node and the site's node_modules (npm ci).

    pip install numpy scipy pillow fast-simplification
    python3 tools/campus/people.py             # everything
    python3 tools/campus/people.py --lighter   # just the lighter versions, from the full ones
"""

import gzip
import io
import json
import os
import struct
import subprocess
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
CACHE = os.path.join(HERE, 'cache', 'makehuman')
OUT = os.path.join(ROOT, 'public', 'campus')
PACKER = os.path.join(HERE, 'people-pack.mjs')

RAW = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/'
PACK = 'https://files.makehumancommunity.org/asset_packs/{0}/{0}_cc0.zip'
PACKS = ['makehuman_system_assets', 'shirts01', 'pants01', 'shoes01', 'hair01']

SYS = 'makehuman_system_assets'

# --- The outfits --------------------------------------------------------------------
# (name, sex, [(asset path under the cache, part)], eyebrows)
# parts: skin, hair, top, bottom, suit (split into top and bottom), shoes, eyes
OUTFITS = [
    ('tee-jeans', 'male', [(f'{SYS}/clothes/male_casualsuit04', 'suit'), (f'{SYS}/clothes/shoes05', 'shoes'), (f'{SYS}/hair/short02', 'hair')], 'eyebrow001'),
    ('white-tee', 'male', [(f'{SYS}/clothes/male_casualsuit06', 'suit'), (f'{SYS}/clothes/shoes06', 'shoes'), (f'{SYS}/hair/short04', 'hair')], 'eyebrow002'),
    ('jacket', 'male', [(f'{SYS}/clothes/male_casualsuit05', 'suit'), (f'{SYS}/clothes/shoes02', 'shoes'), (f'{SYS}/hair/short03', 'hair')], 'eyebrow003'),
    ('shirt', 'male', [(f'{SYS}/clothes/male_casualsuit02', 'suit'), (f'{SYS}/clothes/shoes04', 'shoes'), (f'{SYS}/hair/afro01', 'hair')], 'eyebrow004'),
    ('polo-cargo', 'male', [('shirts01/clothes/namuhekam_male_polo_shirt', 'top'), ('pants01/clothes/cortu_cargo_pants', 'bottom'), (f'{SYS}/clothes/shoes05', 'shoes'), (f'{SYS}/hair/short01', 'hair')], 'eyebrow005'),
    ('tee-jeans', 'female', [(f'{SYS}/clothes/female_casualsuit01', 'suit'), (f'{SYS}/clothes/shoes05', 'shoes'), (f'{SYS}/hair/ponytail01', 'hair')], 'eyebrow006'),
    ('tee-shorts', 'female', [(f'{SYS}/clothes/female_casualsuit02', 'suit'), (f'{SYS}/clothes/shoes06', 'shoes'), (f'{SYS}/hair/bob02', 'hair')], 'eyebrow007'),
    ('sport', 'female', [(f'{SYS}/clothes/female_sportsuit01', 'suit'), (f'{SYS}/clothes/shoes05', 'shoes'), (f'{SYS}/hair/long01', 'hair')], 'eyebrow008'),
    ('sweater', 'female', [('shirts01/clothes/toigo_fisherman_sweater', 'top'), ('pants01/clothes/toigo_wool_pants', 'bottom'), ('shoes01/clothes/toigo_ankle_boots_female', 'shoes'), (f'{SYS}/hair/braid01', 'hair')], 'eyebrow009'),
]

PROXY = {'male': f'{SYS}/proxymeshes/male1591', 'female': f'{SYS}/proxymeshes/female1605'}
SKIN = {'male': f'{SYS}/skins/young_caucasian_male', 'female': f'{SYS}/skins/young_caucasian_female'}
EYES = f'{SYS}/eyes/low-poly'
EYE_MATERIAL = f'{SYS}/eyes/materials/brown.mhmat'

# part ids in the mesh: what colours them at run time
PART = {'skin': 0, 'hair': 1, 'top': 2, 'bottom': 3, 'orig': 4}
# how a texture is turned into the atlas: brightness only (coloured per
# person), skin tones relative to their mean, or kept as it is
MODE = {'skin': 'skin', 'hair': 'gray', 'top': 'gray', 'bottom': 'gray', 'suit': 'gray', 'shoes': 'orig', 'eyes': 'orig', 'brows': 'gray'}
TILE = {'skin': 512, 'suit': 384, 'top': 384, 'bottom': 384, 'hair': 320, 'shoes': 192, 'eyes': 128, 'brows': 96}
ATLAS = 2048
ATLAS_H = 4096
PAD = 6

# the crowd's joints, in this order (left is the person's left, +x)
DRIVERS = ['body', 'head', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R',
           'upper.L', 'upper.R', 'fore.L', 'fore.R', 'hand.L', 'hand.R']
D = {n: i for i, n in enumerate(DRIVERS)}
START = {}
for s in 'LR':
    START.update({f'upperleg01.{s}': f'thigh.{s}', f'lowerleg01.{s}': f'shin.{s}', f'foot.{s}': f'foot.{s}',
                  f'shoulder01.{s}': f'upper.{s}', f'lowerarm01.{s}': f'fore.{s}', f'wrist.{s}': f'hand.{s}'})
START['neck02'] = 'head'

# metres per MakeHuman unit
UNIT = 0.1
# the near, middle and far versions keep about these shares of the triangles
LODS = [1.0, 0.2, 0.07]


# --- Getting the sources ---------------------------------------------------------------------

def fetch():
    os.makedirs(os.path.join(CACHE, 'base', 'targets'), exist_ok=True)
    wanted = ['3dobjs/base.obj', 'rigs/default.mhskel', 'rigs/default_weights.mhw']
    for sex in ('male', 'female'):
        for m in ('minmuscle', 'averagemuscle', 'maxmuscle'):
            for w in ('minweight', 'averageweight', 'maxweight'):
                wanted.append(f'targets/macrodetails/universal-{sex}-young-{m}-{w}.target')
        for race in ('african', 'asian', 'caucasian'):
            wanted.append(f'targets/macrodetails/{race}-{sex}-young.target')
    for rel in wanted:
        name = os.path.basename(rel)
        dest = os.path.join(CACHE, 'base', 'targets' if rel.startswith('targets') else '', name)
        if not os.path.exists(dest):
            print('fetching', rel)
            urllib.request.urlretrieve(RAW + rel, dest)
    for p in PACKS:
        folder = os.path.join(CACHE, p)
        if os.path.isdir(folder):
            continue
        z = os.path.join(CACHE, f'{p}_cc0.zip')
        if not os.path.exists(z):
            print('fetching', p)
            urllib.request.urlretrieve(PACK.format(p), z)
        with zipfile.ZipFile(z) as f:
            f.extractall(folder)


# --- Reading MakeHuman files -------------------------------------------------------------------

def read_obj(path):
    v, vt, faces, groups = [], [], [], []
    group = ''
    with open(path, encoding='utf-8', errors='ignore') as f:
        for ln in f:
            if ln.startswith('v '):
                v.append([float(x) for x in ln.split()[1:4]])
            elif ln.startswith('vt '):
                vt.append([float(x) for x in ln.split()[1:3]])
            elif ln.startswith('g '):
                group = ln.split()[1] if len(ln.split()) > 1 else ''
            elif ln.startswith('f '):
                corners = []
                for c in ln.split()[1:]:
                    p = c.split('/')
                    corners.append((int(p[0]) - 1, int(p[1]) - 1 if len(p) > 1 and p[1] else -1))
                faces.append(corners)
                groups.append(group)
    return np.array(v, np.float64), np.array(vt, np.float64) if vt else np.zeros((0, 2)), faces, groups


def read_target(path):
    idx, d = [], []
    with open(path) as f:
        for ln in f:
            if ln.startswith('#') or not ln.strip():
                continue
            p = ln.split()
            idx.append(int(p[0]))
            d.append([float(p[1]), float(p[2]), float(p[3])])
    return np.array(idx, dtype=np.int64), np.array(d, dtype=np.float64).reshape(-1, 3)


def read_fit(path):
    """A .mhclo or .proxy: how each of its vertices follows the base mesh"""
    out = {'refs': [], 'w': [], 'd': [], 'delete': set(), 'scale': [None, None, None], 'obj': None, 'material': None}
    mode = None
    with open(path, encoding='utf-8', errors='ignore') as f:
        for ln in f:
            s = ln.strip()
            if not s or s.startswith('#'):
                continue
            p = s.split()
            k = p[0]
            if k[0].isalpha() or k[0] == '_':
                # other keywords can sit between 'verts' and its lines
                mode = {'verts': 'verts', 'delete_verts': 'delete'}.get(k, mode)
                if k in ('x_scale', 'y_scale', 'z_scale'):
                    out['scale']['xyz'.index(k[0])] = (int(p[1]), int(p[2]), float(p[3]))
                elif k == 'obj_file':
                    out['obj'] = p[1]
                elif k == 'material':
                    out['material'] = p[1]
                continue
            if mode == 'verts':
                if len(p) == 1:
                    out['refs'].append([int(p[0])] * 3)
                    out['w'].append([1, 0, 0])
                    out['d'].append([0, 0, 0])
                else:
                    out['refs'].append([int(x) for x in p[:3]])
                    out['w'].append([float(x) for x in p[3:6]])
                    out['d'].append([float(x) for x in p[6:9]])
            elif mode == 'delete':
                i = 0
                while i < len(p):
                    if i + 2 < len(p) and p[i + 1] == '-':
                        out['delete'].update(range(int(p[i]), int(p[i + 2]) + 1))
                        i += 3
                    else:
                        out['delete'].add(int(p[i]))
                        i += 1
    out['refs'] = np.array(out['refs'])
    out['w'] = np.array(out['w'])
    out['d'] = np.array(out['d'])
    return out


def fitted(fit, base):
    pos = (base[fit['refs']] * fit['w'][..., None]).sum(1)
    scale = np.ones(3)
    for i, s in enumerate(fit['scale']):
        if s:
            a, b, den = s
            scale[i] = abs(base[a, i] - base[b, i]) / den
    return pos + fit['d'] * scale


def read_mat(path):
    """A .mhmat: its textures, by kind"""
    out = {}
    with open(path, encoding='utf-8', errors='ignore') as f:
        for ln in f:
            p = ln.split()
            if len(p) >= 2 and p[0] in ('diffuseTexture', 'aomapTexture'):
                out[p[0]] = p[1]
    return out


# --- The body ------------------------------------------------------------------------------------

class Base:
    def __init__(self):
        b = os.path.join(CACHE, 'base')
        self.v, _, self.faces, self.groups = read_obj(os.path.join(b, 'base.obj'))
        skel = json.load(open(os.path.join(b, 'default.mhskel')))
        self.joints = skel['joints']
        parent = {n: d['parent'] for n, d in skel['bones'].items()}

        def driver(bone):
            while bone:
                if bone in START:
                    return START[bone]
                bone = parent[bone]
            return 'body'

        weights = json.load(open(os.path.join(b, 'default_weights.mhw')))['weights']
        W = np.zeros((len(self.v), len(DRIVERS)))
        for bone, vw in weights.items():
            if bone == 'neck01':
                for i, w in vw:
                    W[i, D['body']] += w * 0.5
                    W[i, D['head']] += w * 0.5
                continue
            k = D[driver(bone)]
            for i, w in vw:
                W[i, k] += w
        # vertices with no weight (some helpers) take their nearest weighted neighbour's
        s = W.sum(1)
        have = s > 1e-6
        tree = cKDTree(self.v[have])
        _, near = tree.query(self.v[~have])
        W[~have] = W[have][near]
        self.W = W / W.sum(1, keepdims=True)

        self.targets = {}
        for name in os.listdir(os.path.join(b, 'targets')):
            self.targets[name[:-7]] = read_target(os.path.join(b, 'targets', name))

    def body(self, sex, weight='averageweight', muscle='averagemuscle'):
        co = self.v.copy()
        i, d = self.targets[f'universal-{sex}-young-{muscle}-{weight}']
        co[i] += d
        for race in ('african', 'asian', 'caucasian'):
            i, d = self.targets[f'{race}-{sex}-young']
            co[i] += d / 3
        return co

    def joint(self, co, name):
        return co[self.joints[name]].mean(0)


def rotation(a, b):
    """The smallest turn taking direction a onto direction b"""
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    s = np.linalg.norm(v)
    if s < 1e-9:
        return np.eye(3)
    k = v / s
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    ang = np.arctan2(s, c)
    return np.eye(3) + np.sin(ang) * K + (1 - np.cos(ang)) * K @ K


def rest_pose(base, co):
    """Each joint's turn and where its pivot moves, to hang the arms and legs
    straight down: (R, p, p') per driver"""
    J = lambda n: base.joint(co, n)
    down = np.array([0, -1.0, 0])
    T = {}
    T['body'] = (np.eye(3), np.zeros(3), np.zeros(3))
    neck = J('neck01____head')
    T['head'] = (np.eye(3), neck, neck)
    for s in 'LR':
        hip, knee, ankle = J(f'upperleg01.{s}____head'), J(f'lowerleg01.{s}____head'), J(f'foot.{s}____head')
        Rt = rotation(knee - hip, down)
        Rs = rotation(ankle - knee, down)
        knee2 = hip + Rt @ (knee - hip)
        ankle2 = knee2 + Rs @ (ankle - knee)
        T[f'thigh.{s}'] = (Rt, hip, hip)
        T[f'shin.{s}'] = (Rs, knee, knee2)
        T[f'foot.{s}'] = (np.eye(3), ankle, ankle2)
        sh, el, wr = J(f'upperarm01.{s}____head'), J(f'lowerarm01.{s}____head'), J(f'wrist.{s}____head')
        Ru = rotation(el - sh, down)
        Rf = rotation(wr - el, down)
        el2 = sh + Ru @ (el - sh)
        wr2 = el2 + Rf @ (wr - el)
        T[f'upper.{s}'] = (Ru, sh, sh)
        T[f'fore.{s}'] = (Rf, el, el2)
        T[f'hand.{s}'] = (Rf, wr, wr2)
    return T


def skin(T, pos, W, nrm=None):
    out = np.zeros_like(pos)
    nout = np.zeros_like(pos) if nrm is not None else None
    for k, name in enumerate(DRIVERS):
        R, p, p2 = T[name]
        w = W[:, k:k + 1]
        if not w.any():
            continue
        out += w * ((pos - p) @ R.T + p2)
        if nrm is not None:
            nout += w * (nrm @ R.T)
    if nrm is not None:
        nout /= np.linalg.norm(nout, axis=1, keepdims=True) + 1e-12
    return out, nout


def vertex_normals(pos, tris):
    n = np.zeros_like(pos)
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    for i in range(3):
        np.add.at(n, tris[:, i], fn)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


# --- Assets: a fitted mesh with its texture -----------------------------------------------------

class Piece:
    """One fitted asset, split into render vertices (one per position and uv)"""

    def __init__(self, base, folder, part, bodies, rest, hidden=None):
        self.folder = folder
        self.part = part
        files = os.listdir(folder)
        fitfile = next(f for f in files if f.endswith('.mhclo') or f.endswith('.proxy'))
        fit = read_fit(os.path.join(folder, fitfile))
        self.delete = fit['delete']
        objfile = fit['obj'] or next(f for f in files if f.endswith('.obj'))
        v, vt, faces, _ = read_obj(os.path.join(folder, objfile))
        assert len(v) == len(fit['refs']), (folder, len(v), len(fit['refs']))
        # material and textures
        mat = fit['material'] or next((f for f in files if f.endswith('.mhmat')), None)
        self.texture = self.ao = None
        if mat:
            mpath = mat if os.path.isabs(mat) else os.path.join(folder, mat)
            if os.path.exists(mpath):
                m = read_mat(mpath)
                self.texture = self.find(folder, m.get('diffuseTexture'))
                self.ao = self.find(folder, m.get('aomapTexture'))
        # where it sits on each body, and its joints' weights
        co = {k: fitted(fit, b) for k, b in bodies.items()}
        W = (base.W[fit['refs']] * fit['w'][..., None]).sum(1)
        W /= W.sum(1, keepdims=True) + 1e-12
        # which vertices to keep: those not hidden (the body, under clothes)
        keep = np.ones(len(v), bool)
        if hidden:
            main = fit['refs'][np.arange(len(v)), np.argmax(fit['w'], 1)]
            keep = ~np.isin(main, list(hidden))
        tris, every = [], []
        for f in faces:
            for i in range(1, len(f) - 1):
                tri = (f[0], f[i], f[i + 1])
                every.append([c[1] for c in tri])
                if all(keep[c[0]] for c in tri):
                    tris.append(tri)
        # the texture's islands are all of them, hidden or not: another
        # outfit sharing this texture may show what this one hides
        self.uv_all = np.array(every)
        self.rest_co = co['avg']
        avg = co['avg']
        tri_v = np.array([[c[0] for c in t] for t in tris])
        n = vertex_normals(avg, tri_v)
        self.pos, self.nrm = skin(rest, avg, W, n)
        self.heavy = skin(rest, co['heavy'], W)[0] - self.pos
        self.W = W
        self.vt = vt
        self.tri_v = tri_v
        self.tri_t = np.array([[c[1] for c in t] for t in tris])

    @staticmethod
    def find(folder, name):
        if not name:
            return None
        for cand in (os.path.join(folder, name), os.path.join(folder, os.path.basename(name))):
            if os.path.exists(cand):
                return cand
        # system textures referenced from elsewhere in the pack
        for root, _, files in os.walk(os.path.dirname(folder)):
            if os.path.basename(name) in files:
                return os.path.join(root, os.path.basename(name))
        return None


def covered(base, co, garment):
    """The body under a garment that doesn't list it: base vertices with
    the garment just outside them, away from its edges (cuffs, collar, hem)"""
    tris = []
    for f in base.faces:
        for i in range(1, len(f) - 1):
            tris.append((f[0][0], f[i][0], f[i + 1][0]))
    nrm = vertex_normals(co, np.array(tris))
    g = garment.rest_co
    t = garment.tri_v
    edges = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    uniq, count = np.unique(edges, axis=0, return_counts=True)
    rim = np.unique(uniq[count == 1])
    d, near = cKDTree(g[np.unique(t)]).query(co)
    near = np.unique(t)[near]
    out = ((g[near] - co) * nrm).sum(1) > -0.05
    far_from_rim = cKDTree(g[rim]).query(co)[0] > 0.6 if len(rim) else np.ones(len(co), bool)
    # MakeHuman units are decimetres
    return set(np.nonzero((d < 0.5) & out & far_from_rim)[0].tolist())


def components(tri_v, n):
    """Connected pieces of a mesh (a suit's shirt and its trousers)"""
    parent = np.arange(n)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for t in tri_v:
        a, b, c = find(t[0]), find(t[1]), find(t[2])
        parent[b] = a
        parent[find(c)] = a
    return np.array([find(i) for i in range(n)])


# --- The atlas ----------------------------------------------------------------------------------

def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


class Atlas:
    def __init__(self):
        self.img = np.zeros((ATLAS_H, ATLAS, 4), np.uint8)
        self.tiles = {}
        # shelves: [y, height, x used]; a tile goes on a shelf of its own height
        self.shelves = []
        self.bottom = 0

    def place(self, size):
        s = size + 2 * PAD
        fits = [sh for sh in self.shelves if sh[1] >= s and sh[2] + s <= ATLAS]
        if fits:
            shelf = min(fits, key=lambda sh: sh[1])
            at = (shelf[2] + PAD, shelf[0] + PAD)
            shelf[2] += s
            return at
        if self.bottom + s > ATLAS_H:
            raise RuntimeError('atlas full')
        self.shelves.append([self.bottom, s, s])
        self.bottom += s
        return (PAD, self.bottom - s + PAD)

    def add(self, key, path, ao, mode, size, uv_tris):
        """A texture, converted by mode; returns its tile (x, y, size)"""
        if key in self.tiles:
            return self.tiles[key]
        if path is None:
            im = np.full((size, size, 4), 255, np.uint8)
            im[..., :3] = 128
        else:
            src = Image.open(path).convert('RGBA').resize((size, size), Image.LANCZOS)
            a = np.asarray(src).astype(np.float64) / 255
            rgb = srgb_to_linear(a[..., :3])
            if ao:
                occ = np.asarray(Image.open(ao).convert('L').resize((size, size), Image.LANCZOS)).astype(np.float64) / 255
                rgb *= (0.35 + 0.65 * occ)[..., None]
            # the mean over what the mesh actually uses
            mask = Image.new('L', (size, size), 0)
            dr = ImageDraw.Draw(mask)
            for t in uv_tris:
                dr.polygon([(u * size, (1 - v) * size) for u, v in t], fill=255)
            m = (np.asarray(mask) > 0) & (a[..., 3] > 0.5)
            if m.sum() < 16:
                m = a[..., 3] > 0.5
            if mode == 'gray':
                lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
                mean = max(lum[m].mean(), 1e-3)
                out = np.repeat((lum / mean)[..., None], 3, 2)
            elif mode == 'skin':
                mean = np.maximum(rgb[m].mean(0), 1e-3)
                out = rgb / mean
            else:
                out = rgb
            # bleed what the mesh uses out over the rest of the tile, so a
            # simplified triangle reaching past an island's edge (or a
            # blurred mip level) still finds the right colour
            inside = np.asarray(mask) > 0
            if inside.any():
                from scipy.ndimage import distance_transform_edt
                _, (iy, ix) = distance_transform_edt(~inside, return_indices=True)
                out = out[iy, ix]
                alpha = np.where(inside, a[..., 3], a[..., 3][iy, ix])
            else:
                alpha = a[..., 3]
            im = np.zeros((size, size, 4), np.uint8)
            im[..., :3] = np.clip(out * 0.5 * 255 + 0.5, 0, 255)
            im[..., 3] = np.clip(alpha * 255 + 0.5, 0, 255)
        x, y = self.place(size)
        padded = np.pad(im, ((PAD, PAD), (PAD, PAD), (0, 0)), mode='edge')
        self.img[y - PAD:y + size + PAD, x - PAD:x + size + PAD] = padded
        self.tiles[key] = (x, y, size)
        return self.tiles[key]

    @staticmethod
    def remap(uv, tile):
        x, y, s = tile
        u = np.clip(uv[:, 0], 0, 1)
        v = np.clip(uv[:, 1], 0, 1)
        return np.stack([(x + u * s) / ATLAS, (y + (1 - v) * s) / ATLAS_H], 1)


# --- Building an outfit ------------------------------------------------------------------------

def build(base, atlas, name, sex, items, brows):
    bodies = {'avg': base.body(sex), 'heavy': base.body(sex, 'maxweight')}
    rest = rest_pose(base, bodies['avg'])
    root = CACHE
    pieces = []
    hidden = set()
    for path, part in items:
        p = Piece(base, os.path.join(root, path), part, bodies, rest)
        hidden |= p.delete if p.delete or part not in ('top', 'bottom', 'suit') else covered(base, bodies['avg'], p)
        pieces.append(p)
    body = Piece(base, os.path.join(root, PROXY[sex]), 'skin', bodies, rest, hidden)
    skinmat = read_mat(os.path.join(root, SKIN[sex], os.path.basename(SKIN[sex]) + '.mhmat'))
    body.texture = Piece.find(os.path.join(root, SKIN[sex]), skinmat.get('diffuseTexture'))
    eyes = Piece(base, os.path.join(root, EYES), 'eyes', bodies, rest)
    eyemat = read_mat(os.path.join(root, EYE_MATERIAL))
    eyes.texture = Piece.find(os.path.join(root, f'{SYS}/eyes/materials'), eyemat.get('diffuseTexture'))
    brow = Piece(base, os.path.join(root, f'{SYS}/eyebrows/{brows}'), 'brows', bodies, rest)
    brow.texture = os.path.join(root, f'{SYS}/eyebrows/{brows}/{brows}.png')
    pieces = [body, eyes] + pieces + [brow]

    # gather render vertices: one per (piece, position, uv)
    P, N, UV, WS, PT, H, tris, double = [], [], [], [], [], [], [], []
    hip_y = rest['thigh.L'][2][1]
    for pc in pieces:
        uv_tris = pc.vt[pc.uv_all] if len(pc.vt) else []
        mode = MODE[pc.part]
        tile = atlas.add((pc.texture, pc.ao, mode), pc.texture, pc.ao, mode, TILE[pc.part], uv_tris)
        part = {'skin': 'skin', 'hair': 'hair', 'brows': 'hair', 'top': 'top', 'bottom': 'bottom', 'shoes': 'orig', 'eyes': 'orig'}.get(pc.part)
        vpart = np.full(len(pc.pos), PART[part] if part else 0)
        if pc.part == 'suit':
            comp = components(pc.tri_v, len(pc.pos))
            for c in np.unique(comp[np.unique(pc.tri_v)]):
                idx = comp == c
                vpart[idx] = PART['top'] if pc.pos[idx, 1].mean() > hip_y + 0.4 else PART['bottom']
        key = {}
        start = len(P)
        for t_v, t_t in zip(pc.tri_v, pc.tri_t):
            for vi, ti in zip(t_v, t_t):
                k = (vi, ti)
                if k not in key:
                    key[k] = len(P)
                    P.append(pc.pos[vi])
                    N.append(pc.nrm[vi])
                    UV.append(pc.vt[ti] if ti >= 0 and len(pc.vt) else (0.5, 0.5))
                    WS.append(pc.W[vi])
                    PT.append(vpart[vi])
                    H.append(pc.heavy[vi])
            tris.append([key[(vi, ti)] for vi, ti in zip(t_v, t_t)])
            # clothes are open (a jacket's front, under a hem): both sides
            double.append(pc.part in ('hair', 'brows', 'top', 'bottom', 'suit'))
        uv = np.array(UV[start:])
        UV[start:] = list(Atlas.remap(uv, tile))
    P = np.array(P)
    N = np.array(N)
    UV = np.array(UV)
    WS = np.array(WS)
    PT = np.array(PT)
    H = np.array(H)
    tris = np.array(tris)
    double = np.array(double)

    # into metres: feet on the ground, between the hips, facing +z
    hipL = rest['thigh.L'][2]
    hipR = rest['thigh.R'][2]
    origin = np.array([(hipL[0] + hipR[0]) / 2, P[:, 1].min(), (hipL[2] + hipR[2]) / 2])
    P = (P - origin) * UNIT
    H = H * UNIT
    J = {k: (v[2] - origin) * UNIT for k, v in rest.items()}

    # the person's left must be +x
    assert J['thigh.L'][0] > 0, 'left is not +x'

    skeleton = {
        'hip': J['thigh.L'].tolist(),
        'thigh': float(J['thigh.L'][1] - J['shin.L'][1]),
        'shin': float(J['shin.L'][1] - J['foot.L'][1]),
        'shoulder': J['upper.L'].tolist(),
        'upper': float(J['upper.L'][1] - J['fore.L'][1]),
        'fore': float(J['fore.L'][1] - J['hand.L'][1]),
        'neck': J['head'].tolist(),
        'height': float(P[:, 1].max()),
    }
    # the back, at the chest, for a backpack
    torso = (PT != PART['skin']) & (np.abs(P[:, 0]) < 0.12) & (np.abs(P[:, 1] - skeleton['shoulder'][1] + 0.2) < 0.08)
    skeleton['back'] = float(P[torso, 2].min()) if torso.any() else -0.12

    # top four joints per vertex
    order = np.argsort(-WS, 1)[:, :4]
    w4 = np.take_along_axis(WS, order, 1)
    w4 /= w4.sum(1, keepdims=True)
    lods = [pack(*decimate(k, P, N, UV, order, w4, PT, H, tris, double)) for k in LODS]
    print(f'{sex:6s} {name:12s}', '  '.join(f'{l["count"]:5d} v {len(l["index"]) // 3:5d} t' for l in lods), f' height {skeleton["height"]:.2f}')
    return {'name': name, 'sex': sex, 'skeleton': skeleton, 'lods': lods}


def closest(p, a, b, c):
    """The nearest points to p on triangles a b c: their weights of the corners, and how far"""
    ab, ac = b - a, c - a
    n = np.cross(ab, ac)
    nn = (n * n).sum(1) + 1e-18
    ap = p - a
    w2 = (np.cross(ab, ap) * n).sum(1) / nn
    w1 = (np.cross(ap, ac) * n).sum(1) / nn
    w = np.stack([1 - w1 - w2, w1, w2], 1)
    # outside it: the nearest on its three edges
    d = np.linalg.norm((w[:, :, None] * np.stack([a, b, c], 1)).sum(1) - p, axis=1)
    best = np.where((w >= 0).all(1), d, np.inf)
    out = w.copy()
    for i, j, u, v in ((0, 1, a, b), (1, 2, b, c), (2, 0, c, a)):
        e = v - u
        t = np.clip(((p - u) * e).sum(1) / ((e * e).sum(1) + 1e-18), 0, 1)
        d = np.linalg.norm(u + e * t[:, None] - p, axis=1)
        near = d < best
        best = np.where(near, d, best)
        edge = np.zeros_like(w)
        edge[:, i] = 1 - t
        edge[:, j] = t
        out[near] = edge[near]
    return out, best


def islands(tris, n):
    """Which piece of its texture each triangle is in: those joined by shared corners"""
    up = np.arange(n)

    def root(i):
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i

    for t in tris:
        a = root(t[0])
        up[root(t[1])] = a
        up[root(t[2])] = a
    return np.array([root(t[0]) for t in tris])


def decimate(keep, P, N, UV, SI, SW, PT, H, tris, double):
    """A lighter mesh, part by part (so colours keep their edges).

    A corner is doubled wherever the texture has a seam, so as it stands a
    face or a pair of shorts is several sheets lying edge to edge, and
    simplified like that each sheet's edge was drawn in by itself: people a
    little way off had tears across their faces and daylight round their
    sleeves. So the sheets are joined first, simplified as one, and only then
    parted along the seams again: each triangle left takes the piece of
    texture it lies over, and its corners take what's at the nearest point of
    that piece on the full mesh."""
    if keep >= 1:
        return P, N, UV, SI, SW, PT, H, tris, double
    import fast_simplification as fs
    out = {k: [] for k in ('P', 'N', 'UV', 'SI', 'SW', 'PT', 'H', 'I', 'D')}
    base = 0
    dense = np.zeros((len(P), len(DRIVERS)))
    for k in range(4):
        np.add.at(dense, (np.arange(len(P)), SI[:, k]), SW[:, k])
    for part in np.unique(PT):
        for dbl in (False, True):
            sel = (PT[tris[:, 0]] == part) & (double == dbl)
            if not sel.any():
                continue
            t = tris[sel]
            if len(t) <= 300:
                used, tt = np.unique(t, return_inverse=True)
                got = P[used], N[used], UV[used], SI[used], SW[used], H[used], tt.reshape(-1, 3)
            else:
                got = lighter(fs, keep, P, N, UV, dense, H, t)
            for k, v in zip(('P', 'N', 'UV', 'SI', 'SW', 'H'), got[:6]):
                out[k].append(np.asarray(v, np.float64) if k != 'SI' else v)
            out['PT'].append(np.full(len(got[0]), part))
            out['I'].append(got[6] + base)
            out['D'].append(np.full(len(got[6]), dbl))
            base += len(got[0])
    g = {k: np.concatenate(v) for k, v in out.items()}
    return g['P'], g['N'], g['UV'], g['SI'], g['SW'], g['PT'], g['H'], g['I'], g['D']


def lighter(fs, keep, P, N, UV, dense, H, t):
    """One part of a figure with about `keep` of its triangles (see decimate)"""
    _, first, one = np.unique(np.round(P * 1e4).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    whole = one.reshape(-1)[t]
    whole = whole[(whole[:, 0] != whole[:, 1]) & (whole[:, 1] != whole[:, 2]) & (whole[:, 2] != whole[:, 0])]
    used, tt = np.unique(whole, return_inverse=True)
    pts = P[first[used]]
    pts2, tt2 = fs.simplify(pts.astype(np.float32), tt.reshape(-1, 3).astype(np.int64), target_reduction=1 - keep, agg=4)
    pts2 = np.asarray(pts2, np.float64)
    tt2 = np.asarray(tt2)

    isle = islands(t, len(P))
    mid = P[t].mean(1)
    face = np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]])
    face /= np.linalg.norm(face, axis=1, keepdims=True) + 1e-12
    trees = {}
    for i in np.unique(isle):
        mine = np.nonzero(isle == i)[0]
        trees[i] = (mine, cKDTree(mid[mine]))
    every = cKDTree(mid)
    mid2 = pts2[tt2].mean(1)
    face2 = np.cross(pts2[tt2[:, 1]] - pts2[tt2[:, 0]], pts2[tt2[:, 2]] - pts2[tt2[:, 0]])
    face2 /= np.linalg.norm(face2, axis=1, keepdims=True) + 1e-12

    key, corners, index = {}, [], []
    for f, tri in enumerate(tt2):
        # the piece it lies over: what's nearest its middle and faces its way
        _, near = every.query(mid2[f], k=min(16, len(t)))
        near = np.atleast_1d(near)
        near = near[(face[near] @ face2[f]) > 0.2] if ((face[near] @ face2[f]) > 0.2).any() else near
        _, d = closest(mid2[f][None].repeat(len(near), 0), *(P[t[near, k]] for k in range(3)))
        i = isle[near[np.argmin(d)]]
        row = []
        for v in tri:
            at = key.get((v, i))
            if at is None:
                at = key[(v, i)] = len(corners)
                mine, tree = trees[i]
                _, c = tree.query(pts2[v], k=min(24, len(mine)))
                c = mine[np.atleast_1d(c)]
                w, d = closest(pts2[v][None].repeat(len(c), 0), *(P[t[c, k]] for k in range(3)))
                q = np.argmin(d)
                corners.append((v, t[c[q]], w[q]))
            row.append(at)
        index.append(row)
    index = np.array(index)
    at = np.array([c[0] for c in corners])
    of = np.array([c[1] for c in corners])
    w = np.array([c[2] for c in corners])[:, :, None]
    P2 = pts2[at]
    n = (N[of] * w).sum(1)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    W = (dense[of] * w).sum(1)
    order = np.argsort(-W, 1)[:, :4]
    w4 = np.take_along_axis(W, order, 1)
    w4 /= w4.sum(1, keepdims=True)
    return P2, n, (UV[of] * w).sum(1), order, w4, (H[of] * w).sum(1), index


def pack(P, N, UV, SI, SW, PT, H, tris, double):
    # straightening the arms and legs folds a few triangles over in the
    # armpits and crotch; turn them to face out, the way their corners do
    fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    back = ((fn * N[tris].sum(1)).sum(1) < 0) & ~double
    tris = tris.copy()
    tris[back] = tris[back][:, ::-1]
    # clothes and hair (drawn both sides) last, as their own group
    order = np.argsort(double, kind='stable')
    tris = tris[order]
    split = int((~double).sum())
    return {
        'count': len(P),
        'position': np.round(P / 2.5 * 32767).astype(np.int16),
        'normal': np.round(N * 127).astype(np.int8),
        'uv': np.round(np.clip(UV, 0, 1) * 65535).astype(np.uint16),
        'skinIndex': SI.astype(np.uint8),
        'skinWeight': np.round(SW * 255).astype(np.uint8),
        'part': PT.astype(np.uint8),
        'heavy': np.round(np.clip(H / 0.12, -1, 1) * 127).astype(np.int8),
        'index': tris.reshape(-1).astype(np.uint16),
        'split': split * 3,
    }


ARRAYS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight', 'part', 'heavy', 'index']


def write(models, atlas):
    os.makedirs(OUT, exist_ok=True)
    h = atlas.bottom + (-atlas.bottom) % 4
    # uvs count pixels from the top of a 4096-high atlas; the image is cropped to h
    header = {'version': 1, 'drivers': DRIVERS, 'parts': PART, 'scale': {'position': 2.5, 'heavy': 0.12},
              'atlas': {'width': ATLAS, 'height': h, 'vScale': ATLAS_H / h}}
    save(header, models)
    Image.fromarray(atlas.img[:h]).save(os.path.join(OUT, 'people.webp'), quality=82, method=6)
    print('wrote', os.path.getsize(os.path.join(OUT, 'people.webp')) // 1024, 'KB atlas', f'({ATLAS}x{h})')


def save(header, models):
    blob = io.BytesIO()
    header = {**header, 'models': []}
    for m in models:
        hm = {'name': m['name'], 'sex': m['sex'], 'skeleton': m['skeleton'], 'lods': []}
        for lod in m['lods']:
            hl = {'count': lod['count'], 'split': lod['split']}
            for k in ARRAYS:
                a = np.ascontiguousarray(lod[k])
                pad = (-blob.tell()) % 4
                blob.write(b'\0' * pad)
                hl[k] = [blob.tell(), int(a.size), str(a.dtype)]
                blob.write(a.tobytes())
            hm['lods'].append(hl)
        header['models'].append(hm)
    head = json.dumps(header).encode()
    head += b' ' * ((-len(head)) % 4)
    data = struct.pack('<I', len(head)) + head + blob.getvalue()
    path = os.path.join(OUT, 'people.bin.gz')
    with open(path, 'wb') as out, gzip.GzipFile('', 'wb', 9, out, mtime=0) as f:
        f.write(data)
    # what the site loads is coded smaller (the same arrays, read back the same)
    subprocess.run(['node', PACKER, path], check=True)
    print('wrote', os.path.getsize(path) // 1024, 'KB')


def relight():
    """Only the lighter versions again, from the full ones already baked (so
    without the sources: nothing nearest you changes)"""
    # (as save() wrote it, before it was packed)
    raw = subprocess.run(['node', PACKER, '--unpack', os.path.join(OUT, 'people.bin.gz')], stdout=subprocess.PIPE, check=True).stdout
    n = struct.unpack('<I', raw[:4])[0]
    header = json.loads(raw[4:4 + n])
    data = raw[4 + n:]
    models = []
    for m in header['models']:
        L = m['lods'][0]
        a = {k: np.frombuffer(data, L[k][2], L[k][1], L[k][0]) for k in ARRAYS}
        full = {**a, 'count': L['count'], 'split': L['split']}
        tris = a['index'].reshape(-1, 3).astype(int)
        mesh = (a['position'].reshape(-1, 3) / 32767 * 2.5, a['normal'].reshape(-1, 3) / 127, a['uv'].reshape(-1, 2) / 65535,
                a['skinIndex'].reshape(-1, 4).astype(int), a['skinWeight'].reshape(-1, 4) / 255, a['part'],
                a['heavy'].reshape(-1, 3) / 127 * 0.12, tris, np.arange(len(tris)) * 3 >= L['split'])
        lods = [full] + [pack(*decimate(k, *mesh)) for k in LODS[1:]]
        print(f'{m["sex"]:6s} {m["name"]:12s}', '  '.join(f'{l["count"]:5d} v {len(l["index"]) // 3:5d} t' for l in lods))
        models.append({**m, 'lods': lods})
    del header['models']
    save(header, models)


def main():
    if '--lighter' in sys.argv:
        return relight()
    fetch()
    base = Base()
    atlas = Atlas()
    models = [build(base, atlas, *o) for o in OUTFITS]
    write(models, atlas)


if __name__ == '__main__':
    sys.exit(main())
