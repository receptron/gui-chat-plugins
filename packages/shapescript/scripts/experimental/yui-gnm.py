"""Offline GNM v4 portrait experiment. Run in a scratch folder (see PEOPLE-PLAN.md)."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import xatlas
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.linalg import solve
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

# These targets and the final art direction are specific to the Yui reference sheet.
refs = ["YuiFrontRef.png", "YuiLaugh.png"]


def check(path, digest):
    with open(path, "rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"Wrong model or metadata: {path}")


def infer():
    from ai_edge_litert.interpreter import Interpreter

    check(
        "model.tflite",
        "78a9d416fa61f290d0c1a22be8a60626e0b6ce4befab048b8f8ba0e5039459cc",
    )
    check(
        "metadata.json",
        "6e3426d4e9d84eeef0fc6fd29b00ed01ce7ea57d7da85e729a00c16bf41102b2",
    )
    i = Interpreter(model_path="model.tflite")
    i.allocate_tensors()
    f = i.get_input_details()[0]
    with open("metadata.json") as metadata:
        idx = json.load(metadata)["signatures"][0]["tasks"][0]["landmarks"][
            "landmark_indices"
        ]

    out = []
    for name, x, y in [("FrontRef", 148, 143), ("Laugh", 160, 138)]:
        im = Image.open(args.references / ("Yui" + name + ".png")).convert("RGB")
        targets = []
        for w in [185, 205, 225]:
            for dx in [-5, 0, 5]:
                left = x - w / 2 + dx
                t = y - w / 2
                pic = im.resize(
                    (448, 448), Image.Resampling.BICUBIC, box=(left, t, left + w, t + w)
                )
                i.set_tensor(f["index"], np.array(pic, dtype=f["dtype"])[None])
                i.invoke()
                pts, _ = [i.get_tensor(z["index"])[0] for z in i.get_output_details()]
                targets.append(pts * w / 448 + [left, t])
        out.append(np.median(targets, axis=0))
    np.savez("targets.npz", pts=out, idx=idx)


def fit():
    a = np.load("head.npz")
    b = np.load("targets.npz")
    idx, pts = b["idx"], b["pts"]
    v = a["template_vertex_positions"].astype(float) * 1000 - [0, 303, 25]
    identity = a["vertex_identity_basis"] * 1000
    E = a["expression_basis"] * 1000
    B = np.concatenate([identity[:, idx], E[:, idx]]).astype(float)
    ni, ne = len(identity), len(E)

    def proj(c):
        return Rotation.from_rotvec(c[:3]).as_matrix()[:2].T * [c[3], -c[3]]

    def cam(x, t, c):
        return least_squares(
            lambda q: (x @ proj(q) + q[4:] - t).ravel(), c, loss="soft_l1", f_scale=3
        ).x

    cs = [[0, 0.05, 0, 0.9, 145, 125], [-0.22, 0.21, 0.2, 0.9, 145, 125]]
    ids = [np.r_[:ni, ni + i * ne : ni + (i + 1) * ne] for i in range(2)]
    x = np.zeros(ni + 2 * ne)
    # Alternate weak-perspective cameras and a robust regularized linear fit.
    # Each view contributes to the same identity block and its own expression block.
    for _ in range(18):
        H = np.diag(np.repeat([6.0, 12.0, 4.0], [ni, ne, ne]))
        r = np.zeros(len(x))
        for j, s in enumerate(ids):
            shape = v[idx] + np.einsum("i,ijk->jk", x[s], B)
            c = cs[j] = cam(shape, pts[j], cs[j])
            w = (1 + ((shape @ proj(c) + c[4:] - pts[j]) / 6) ** 2) ** (-0.25)
            A = ((B @ proj(c)) * w).reshape(len(B), -1)
            y = (pts[j] - c[4:] - v[idx] @ proj(c)) * w
            H[np.ix_(s, s)] += A @ A.T
            r[s] += A @ y.ravel()
        x = solve(H, r, assume_a="pos")
    V = []
    for j, s in enumerate(ids):
        shape = (
            v
            + np.einsum("i,ijk->jk", x[:ni], identity)
            + np.einsum("i,ijk->jk", x[s[ni:]], E)
        )
        V.append(shape)
        uv = shape @ proj(cs[j]) + cs[j][4:]
        error = np.linalg.norm(uv[idx] - pts[j], axis=1)
        print(
            refs[j],
            "before styling, median and p90 in pixels",
            np.percentile(error, [50, 90]),
        )
        if not np.isfinite(error).all() or np.median(error) > 3:
            raise ValueError("Landmark fit failed")
    np.savez(
        "fit.npz", V=V, cs=cs, x=x, uv=[q @ proj(c) + c[4:] for q, c in zip(V, cs)]
    )


def bake():
    a = np.load("head.npz")
    f = np.load("fit.npz")
    V, uv = f["V"], f["uv"]
    groups = a["vertex_groups"]
    tri = a["triangles"]
    size = 1280

    # Compute atlas texel -> triangle and barycentric coordinates once for both poses.
    def raster(u):
        lo = np.floor(u.min(1)).astype(int)
        w, h = (np.ceil(u.max(1)).astype(int) - lo + 1).T
        counts = w * h
        i = np.repeat(np.arange(len(u)), counts)
        k = np.arange(len(i)) - np.repeat(counts.cumsum() - counts, counts)
        x, y = lo[i].T + [k % w[i], k // w[i]]
        d = np.stack([x, y], 1) - u[i, 0]
        A = u[:, 1:] - u[:, :1]
        inv = np.linalg.pinv(A)
        b, c = np.einsum("ij,ijk->ik", d, inv[i]).T
        weights = np.stack([1 - b - c, b, c], 1)
        ok = weights.min(1) >= -1e-6
        return y[ok], x[ok], i[ok], weights[ok]

    remap, faces, coords = xatlas.parametrize(a["template_vertex_positions"], tri)
    assert np.array_equal(remap[faces], tri)
    U = coords[faces].astype(float)
    Y, X, F, W = raster(U * size - 0.5)
    covered = np.zeros((size, size), bool)
    covered[Y, X] = True
    _, indices = distance_transform_edt(~covered, return_indices=True)

    def sample(vals):
        return np.einsum("ij,ijk->ik", W, vals[tri[F]])

    def ramp(x, left, h):
        t = np.clip((x - left) / (h - left), 0, 1)
        return t * t * (3 - 2 * t)

    # Split seams by vertex and atlas coordinate.
    keys, rev = np.unique(
        np.column_stack([tri.ravel(), U.reshape(-1, 2)]), axis=0, return_inverse=True
    )
    ids = keys[:, 0].astype(int)
    # The portraits constrain the face, but neither sees the occiput. Restore
    # the GNM cranial vault with a single rest-space offset for both poses.
    template = a["template_vertex_positions"] * 1000 - [0, 303, 25]
    rear = ramp(-template[:, 2], 0, 62) * ramp(template[:, 1], -99, -40)
    offset = (template * [0.845, 0.89, 0.92] - V[0] * [0.805, 0.89, 0.85]) * rear[
        :, None
    ]
    edges = tri[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    src, dst = edges.T
    count = np.bincount(src, minlength=len(V[0])).clip(1)

    def neighbor_mean(values):
        return np.column_stack(
            [
                np.bincount(src, weights=axis[dst], minlength=len(values)) / count
                for axis in values.T
            ]
        )

    # Shape the sagittal profile in rest coordinates so that expression
    # changes do not move landmarks through the correction field.
    rx, ry, rz = V[0].T

    def relief(y0, width, height):
        return np.exp(-(((ry - y0) / height) ** 2) - (rx / width) ** 2)

    bridge = 2.8 * relief(-17, 13, 21) - 1.4 * relief(1, 14, 10)
    brow = 3.0 * relief(19, 37, 21) + 2.6 * relief(-29, 46, 18)
    muzzle = -1.5 * relief(-67, 35, 17)
    chin = 1.1 * relief(-102, 26, 14)
    turn = -5.0 * ramp(abs(rx), 28, 63) * np.exp(-(((ry - 1) / 47) ** 2))
    profile = (bridge + brow + muzzle + chin + turn) * ramp(rz, 33, 77)
    P = V.copy()
    for j, p in enumerate(P):
        x, y, z = V[j].T
        # Compress ears and narrow temples, keep the eyes wide.
        p[:, 0] = x * (0.89 - 0.085 * ramp(abs(x), 49, 91)) - j * 4 * ramp(
            -y, 8, 65
        ) * ramp(z, 25, 75)
        p[:, 1] = y * 0.89 + 2 + j * 9 * ramp(-y, 62, 100) * ramp(z, 35, 70)
        nose = np.exp(-(((y + 30) / 22) ** 2) - (x / 18) ** 2)
        p[:, 2] = z * 0.85 - 6.4 * nose * ramp(z, 82, 108) + 3 + profile
        p[:, 2] -= groups[11] * j * 6 + groups[12] * j * 4
        p[:, 0] += j * groups[11] * x * 0.13
        p[:, 1] += groups[11] * j * 0.26 * (y + 74)
        p[:, 1] += groups[11] * j * 3.0 - groups[12] * j * 4
        # Blend the open collar ring inside the existing neck.
        neck = ramp(-y, 64, 100) * ramp(z, 74, 38)
        p[:, 0] *= 1 - 0.23 * neck
        p[:, 2] -= neck * 6
        p += offset
        p[:, 2] -= j * 3 * ramp(-y, 90, 112) * ramp(z, 46, 75)
        p[:, 0] -= x * 0.06 * j * np.exp(-(((y + 71) / 19) ** 2)) * ramp(z, 45, 76)
        p[:, 1] += ramp(abs(x), 60, 85) * ramp(z, 55, 10) * 8
        # Raise the underside behind the chin, away from the visible face.
        p[:, 1] += 2.1 * ramp(-ry, 88, 111) * ramp(rz, 87, 47) * ramp(rz, 15, 45)
        # Close the lower ring inside the torso even in the tipped pose.
        collar = ramp(-V[0, :, 1], 89, 119) * ramp(V[0, :, 2], 68, 42)
        p[:, [0, 2]] *= 1 - 0.43 * collar[:, None]
        # Relax the underside only. The shared mask keeps the two poses aligned.
        mask = ramp(-V[0, :, 1], 65, 102) * ramp(V[0, :, 2], 85, 50) * groups[1]
        for _ in range(4):
            p += (neighbor_mean(p) - p) * mask[:, None] * 0.55
    # Manual profile landmarks from YuiSide (290 x 319). In this crop
    # X = 149 - Z, Y = 119 - Y_model. Fit only the visible midsagittal edge.
    rows = [
        91,
        106,
        118,
        126,
        133,
        139,
        145,
        151,
        155,
        159,
        164,
        168,
        174,
        178,
        182,
        186,
        191,
        196,
        202,
        208,
        212,
    ]
    outline = [
        63,
        65,
        65,
        61,
        59,
        55,
        49,
        45,
        46,
        51,
        58,
        58,
        56,
        57,
        60,
        59,
        62,
        65,
        64,
        64,
        65,
    ]
    sx, sy, sz = P[0].T.copy()
    skin = groups[1] > 0
    depths = np.array([sz[skin & (abs(119 - sy - row) < 1.9)].max() for row in rows])
    correction = PchipInterpolator(rows, 149 - np.array(outline) - depths)
    row = 119 - sy
    delta = (
        correction(np.clip(row, rows[0], rows[-1]))
        * ramp(row, 78, 100)
        * ramp(row, 219, 210)
    )
    delta = 0.42 * delta + 0.58 * neighbor_mean(np.column_stack([delta] * 3))[:, 0]
    delta *= np.exp(-((sx / 19) ** 2)) * ramp(sz, 64, 86)
    # Bring the outer orbit back under the brow. Move lids and globe together.
    delta -= (
        4.2
        * np.exp(-(((abs(sx) - 32) / 17) ** 2) - ((sy - 1) / 16) ** 2)
        * ramp(sz, 34, 61)
    )
    P[:, :, 2] += delta
    # Carry the ear and the tissue behind it back in one continuous field.
    ear = (
        ramp(abs(sx), 35, 58)
        * ramp(sz, -73, -9)
        * ramp(sz, 46, 16)
        * ramp(sy, -75, -46)
        * ramp(sy, 38, 6)
    )
    P[:, :, 2] -= ear * 14
    # The mandibular border becomes an internal contour where the neck
    # overlaps it. Shape the cross section across that curve, not the neck silhouette.
    x, y, z = P[0].T.copy()
    edge = PchipInterpolator(
        [75, 90, 108, 126, 139, 146, 151, 155], [216, 213, 207, 200, 193, 186, 175, 165]
    )
    u = 149 - z
    h = y - (119 - edge(np.clip(u, 75, 155)))
    weight = (
        ramp(u, 84, 113)
        * ramp(u, 160, 143)
        * ramp(abs(x), 20, 38)
        * ramp(h, -23, -9)
        * ramp(h, 33, 13)
    )
    radius = 52 - 0.08 * (u - 128) ** 2 / 10 - 0.83 * np.logaddexp(0.0, (6 - h) / 4) * 4
    P[:, :, 0] += 0.5 * weight * (np.sign(x) * radius - x)
    # Relax both sides of the masseter while pinning the lip and chin silhouette.
    relax = (
        ramp(abs(x), 20, 38)
        * ramp(u, 83, 114)
        * ramp(u, 152, 134)
        * ramp(h, 40, 13)
        * ramp(h, -32, -15)
        * (1 - groups[22])
    )
    rest = P[0].copy()
    for _ in range(5):
        rest += 0.6 * relax[:, None] * (neighbor_mean(rest) - rest)
    P += rest - P[0]
    # Preserve the helix and concha as a unit. Blend the attachment
    # through adjacent scalp vertices instead of stretching the lobe
    # with the mandibular cross-section.
    auricle = groups[22].copy().astype(float)
    for _ in range(6):
        auricle = np.maximum(auricle, neighbor_mean(auricle[:, None])[:, 0] * 0.85)
    local = np.column_stack(
        [
            np.sign(rx) * (60.8 + (abs(rx) - 71) * 0.55),
            (ry + 31) * 0.78 - 23,
            (rz - 1) * 1.02 - 9 + 0.085 * (ry + 31),
        ]
    )
    P += (local - P[0]) * auricle[:, None]
    # Round the free edge of the lobule, easing into the cheek below
    # the attachment. Do not smooth the ridges of the upper ear.
    ax, ay, az = P[0].T.copy()
    lobe = ramp(-ay, 30, 44) * auricle
    P[:, :, 2] -= 3.2 * lobe
    P[:, :, 1] -= 3.4 * lobe * ramp(az, 2, -9)
    join = (
        ramp(-ay, 32, 45)
        * ramp(-ay, 58, 49)
        * ramp(abs(ax), 44, 56)
        * ramp(az, -28, -16)
        * ramp(az, 17, 5)
    )
    for _ in range(5):
        P += 0.45 * join[:, None] * (neighbor_mean(P[0]) - P[0])
    # A small tragus in front of the bowl and a raised antihelix.
    ex, ey, ez = P[0].T.copy()
    tragus = np.exp(-(((ey + 26) / 4.2) ** 2) - ((ez + 1) / 3.7) ** 2)
    ridge = np.exp(-(((ey + 19) / 9) ** 2) - ((ez + 15 + 0.18 * (ey + 19)) / 3.3) ** 2)
    P[:, :, 0] += np.sign(ex) * auricle * (2.6 * tragus + 1.8 * ridge)
    # Tuck the upper pinna against the skull while keeping the lobe free.
    P[:, :, 0] -= (
        np.sign(ex) * auricle * ramp(ey, -43, -17) * ramp(abs(ex), 56, 74) * 5.2
    )
    # Ease the helix into the temple and seat the lobe lower.
    P[:, :, 1] -= auricle * (1.1 + 3.3 * ramp(-ey, 24, 43))
    P[:, :, 0] += np.sign(ex) * auricle * (2.7 * ramp(ey, -38, -12) - 1.6)
    # Round the outer edge, preserving the folds inside the pinna.
    outer = auricle * ramp(abs(ex), 64, 72) * ramp(ey, -36, -17)
    for _ in range(4):
        P += (neighbor_mean(P[0]) - P[0]) * outer[:, None] * 0.45
    # Round the turn below the lower lip into the chin.
    P[:, :, 2] -= (
        1.35 * np.exp(-(((sy + 94) / 5) ** 2) - (sx / 17) ** 2) * ramp(sz, 60, 79)
    )
    corner = ramp(-sy, 84, 96) * ramp(sz, 52, 76) * ramp(abs(sx), 34, 17)
    rest = P[0].copy()
    for _ in range(4):
        rest += 0.52 * corner[:, None] * (neighbor_mean(rest) - rest)
    P += rest - P[0]
    # The globe is occluded by the eyelids at full smile. The two edges
    # converge to a common arc, preserving their individual thickness.
    x, y, z = P[1].T.copy()
    arc = 2.95 - 0.032 * (abs(x) - 30) ** 2
    weight = ramp(abs(x), 10, 19) * ramp(abs(x), 50, 40) * ramp(z, 54, 69)
    lid = 0.93 * ramp(abs(y - arc), 15, 3) * weight * groups[0]
    P[1, :, 1] += (arc - y) * lid
    # Keep iris and sclera fixed while the eyelids close over them.
    eyeball = groups[13] > 0.5
    P[1, eyeball] = P[0, eyeball]
    # Relax closed-lid creases without relaxing the open eye.
    smooth = weight * ramp(abs(y - arc), 16, 7) * groups[1]
    for _ in range(5):
        P[1] += 0.46 * smooth[:, None] * (neighbor_mean(P[1]) - P[1])
    # Arch the upper lip above the central incisors and round the
    # corners into the cheeks without stretching the dental opening.
    x, y, z = P[1].T.copy()
    lateral = abs(x + 2)
    front = ramp(z, 39, 69)
    smile = np.exp(-(((y + 54) / 18) ** 2) - ((lateral - 28) / 16) ** 2) * front
    cheek = np.exp(-(((y + 27) / 20) ** 2) - ((lateral - 34) / 20) ** 2) * front
    lip = np.exp(-(((y + 52) / 10) ** 2) - (lateral / 17) ** 2) * front
    P[1, :, 1] += 3.3 * lip - 0.64 * smile + 2.0 * cheek
    lower = np.exp(-(((y + 73) / 11) ** 2) - (lateral / 17) ** 2) * front
    P[1, :, 1] -= 2.55 * lower
    P[1, :, 2] += 1.3 * cheek + 0.7 * lower
    P[1, :, 0] += 0.046 * (x + 2) * np.exp(-(((y + 80) / 19) ** 2)) * front

    P[1, :, 0] -= 0.057 * (x + 2) * smile
    P[1, :, 1] += 1.3 * ramp(-y, 76, 103) * front
    # Keep the corners high while the jaw drops. Let the lower lip arc
    # around a recessed tongue rather than flattening against its tip.
    x, y, z = P[1].T.copy()
    span = abs(x + 1.6)
    front = ramp(z, 42, 69)
    mouth = front * np.exp(-(((y + 59) / 22) ** 2))
    center = np.exp(-((span / 18) ** 2))
    P[1, :, 1] += mouth * (1.6 * ramp(span, 12, 29) - 2.82 * center * ramp(-y, 56, 71))
    P[1, :, 2] += mouth * (1.35 * center * ramp(-y, 56, 71) - 0.1 * ramp(span, 12, 29))
    P[1, :, 0] -= 0.019 * (x + 1.6) * mouth
    P[1, :, 1] -= groups[8] * 6.75
    P[1, :, 2] -= groups[8] * 3.0
    # Soften the lower cheek and keep the chin round as it descends.
    P[1, :, 0] += 0.092 * (x + 2) * front * np.exp(-(((y + 86) / 15) ** 2))
    P[1, :, 1] -= 2.3 * ramp(-y, 69, 90) * front
    apple = np.exp(-(((span - 37) / 16) ** 2) - ((y + 24) / 18) ** 2) * front
    P[1, :, 1] += 1.7 * apple
    P[1, :, 2] += 1.1 * apple
    # Turn out the lower lip at its centre and lift the upper lip.
    roll = np.exp(-(((y + 76) / 4.8) ** 2)) * center * front
    P[1, :, 2] += 2.12 * roll
    P[1, :, 1] += 0.9 * roll + 0.95 * np.exp(-(((y + 51) / 6) ** 2)) * center * front
    # Relax the moving fold beside the mouth, protecting the lip edges.
    soften = (
        front
        * ramp(span, 26, 35)
        * ramp(span, 60, 49)
        * np.exp(-(((y + 49) / 25) ** 2))
        * groups[1]
    )
    for _ in range(9):
        P[1] += 0.42 * soften[:, None] * (neighbor_mean(P[1]) - P[1])
    # Ease the mental crease and the chin point, leaving the neck anchored.
    x, y, z = P[1].T.copy()
    chin = np.exp(-(((y + 97) / 11) ** 2) - ((x + 3) / 20) ** 2) * ramp(z, 43, 66)
    P[1, :, 1] += 2.1 * chin
    P[1, :, 0] += 0.085 * (x + 3) * chin
    P[1, :, 2] += 1.25 * chin
    # Let one corner of the smile lead slightly.
    P[1, :, 1] += (
        0.029
        * (x + 1.6)
        * np.exp(-(((y + 55) / 15) ** 2) - ((abs(x) - 28) / 16) ** 2)
        * ramp(z, 44, 68)
    )
    P[1, :, 1] += (
        1.4
        * np.exp(-(((y - 18) / 8) ** 2) - ((abs(x) - 29) / 14) ** 2)
        * ramp(z, 45, 68)
    )
    # Carry cheek volume down into the jaw on the open pose.
    x, y, z = P[1].T.copy()
    side = abs(x + 2)
    jawline = (
        ramp(side, 21, 38)
        * ramp(z, -12, 23)
        * ramp(-y, 29, 57)
        * ramp(-y, 103, 87)
        * groups[1]
    )
    P[1, :, 0] += (
        0.045
        * (x + 2)
        * np.exp(-(((y + 74) / 19) ** 2))
        * ramp(z, 9, 40)
        * ramp(side, 16, 30)
    )
    for _ in range(12):
        P[1] += 0.38 * jawline[:, None] * (neighbor_mean(P[1]) - P[1])
    # Shorten the laugh pose below the eyelids. Carry the intraoral
    # surfaces with the mouth, fading out at the angle of the jaw.
    x, y, z = P[1].T.copy()
    lift = ramp(-y, 6, 37) * ramp(z, 7, 54)
    P[1, :, 1] += lift * (6.6 - 1.1 * ramp(-y, 72, 100))
    P[1, :, 0] += 2.95 * lift
    cheekline = (
        ramp(abs(x), 22, 45)
        * ramp(z, -19, 22)
        * ramp(-y, 7, 34)
        * ramp(-y, 110, 83)
        * groups[1]
    )
    P[1, :, 0] += (0.065 * x + 0.45) * cheekline
    for _ in range(18):
        P[1] += 0.42 * cheekline[:, None] * (neighbor_mean(P[1]) - P[1])
    # Tuck the corners back and curve the smile around the dental arch.
    s = abs(x + 1.6)
    corner = np.exp(-(((s - 25) / 10) ** 2) - (((y + 54) / 12) ** 2)) * ramp(z, 45, 62)
    P[1, :, 1] -= 0.54 * corner
    P[1, :, 2] -= 1.25 * corner
    P[1, :, 0] += 0.013 * (x + 1.6) * corner
    P[1, :, 0] += 0.135 * (x + 1.6) * np.exp(-(((y + 86) / 18) ** 2)) * ramp(z, 20, 55)
    P[1, :, 1] -= 1.36 * np.exp(-(((y + 51) / 7.2) ** 2)) * ramp(z, 65, 78)
    tongue_lift = groups[8] * (0.35 + 2.05 * np.exp(-((x / 6) ** 2)))
    P[1, :, 1:] += tongue_lift[:, None]
    # Give the lower vermilion a rounder edge as the mouth opens.
    rim = np.exp(-((x / 18) ** 2)) * ramp(z, 65, 77)
    P[1, :, 1] -= rim * 2.85 * np.exp(-(((y + 78) / 6.3) ** 2))
    P[1, :, 2] += rim * 0.25 * np.exp(-(((y + 79) / 5.0) ** 2))
    # Round the outer cheek into the jaw at grazing angles.
    fullness = (
        np.exp(-(((abs(x) - 46) / 14) ** 2) - (((y + 58) / 24) ** 2))
        * ramp(z, -4, 35)
        * groups[1]
    )
    P[1, :, 2] += 1.1 * fullness
    # Smooth the moving cheek and jaw as one continuous surface.
    pad = (
        np.exp(-(((abs(x) - 33) / 16) ** 2) - (((y + 67) / 20) ** 2))
        * ramp(z, 10, 52)
        * groups[1]
    )
    P[1, :, 2] += 2.5 * pad
    P[1, :, 0] += 0.082 * x * pad
    blend = (
        ramp(z, -8, 26)
        * ramp(-y, 20, 44)
        * ramp(-y, 111, 92)
        * ramp(abs(x), 23, 37)
        * groups[1]
    )
    for _ in range(40):
        P[1] += 0.46 * blend[:, None] * (neighbor_mean(P[1]) - P[1])
    # Keep the bridge and tip in the rest frame. Transfer only a small
    # upward and outward motion to the alae as the cheeks rise.
    x, y, z = P[0].T
    wing = ramp(abs(x), 4, 13) * ramp(-y, 20, 35)
    nose = ramp(abs(x), 26, 13) * ramp(z, 72, 83) * ramp(-y, -4, 0) * ramp(-y, 56, 42)
    target = P[0].copy()
    target[:, 0] += 1.15 * np.sign(x) * wing
    target[:, 1] += ramp(-y, 15, 34) * (1.72 * wing)
    # Ease the raised philtrum into the upper lip without folding it
    # over the columella. Keep the corners higher than the lip centre.
    mouth = ramp(z, 53, 80) * ramp(-y, 30, 44) * ramp(-P[1, :, 1], 102, 69)
    P[1, :, 1] -= mouth * (6.7 + 1.65 * ramp(-P[1, :, 1], 64, 41))
    P[1, :, 2] += mouth * 2.4 * ramp(-P[1, :, 1], 63, 46)
    P[1, :, 1] -= groups[8] * 7.0
    # Retain the lip roll under the stable nasal base.
    roll = (
        ramp(z, 76, 87)
        * ramp(abs(x), 21, 6)
        * ramp(-y, 41, 46)
        * ramp(-P[1, :, 1], 56, 49)
    )
    P[1, :, 1] += roll * (-42 + 0.49 * (y + 42) - P[1, :, 1])
    P[1, :, 2] += roll * 1.75 * np.exp(-(((y + 55) / 4.8) ** 2))
    P[1] += nose[:, None] * (target - P[1])

    # Continue the GNM surface down to the shirt. Blend into an elliptical
    # section below the jaw so there is no second neck crossing the chin.
    x, y, z = V[0].T
    h = -y
    neck = ramp(h, 81, 122) * ramp(z, 76, 39) * groups[0]
    angle = np.arctan2(x, z + 1)
    level = h * 0.89 - 2
    stations = [75, 94, 101, 123, 147, 170, 189]

    def section(values):
        return PchipInterpolator(stations, values)(np.clip(level, 75, 189))

    target = np.column_stack(
        [
            2 + section([32, 34, 35, 37, 47, 64, 81]) * np.sin(angle),
            -level,
            section([0, 2, -3, -9, -14, -17, -19])
            - 14 * ramp(level, 85, 149)
            + section([38, 40, 38, 38, 42, 45, 47]) * np.cos(angle),
        ]
    )
    P += (target - P[0]) * neck[:, None]
    relax = ramp(h, 94, 122) * ramp(h, 174, 160) * ramp(z, 75, 43) * groups[0]
    for _ in range(5):
        P += (neighbor_mean(P[0]) - P[0]) * relax[:, None] * 0.55
    # Fill the hollow at the nape and carry the back of the skull
    # into a gentle slope towards the shoulders. Lock the anterior jaw.
    nx, ny, nz = P[0].T.copy()
    depth = -ny
    back = ramp(nz, 18, -30) * ramp(depth, 33, 62) * ramp(depth, 138, 110)
    shift = PchipInterpolator(
        [33, 45, 55, 65, 75, 83, 90, 100, 110, 125, 138],
        [0, 2, 6, 11, 15, 17, 16, 9, 4, 1, 0],
    )(np.clip(depth, 33, 138))
    P[:, :, 2] -= shift * back
    P[:, :, 0] += nx * 0.16 * np.exp(-(((depth - 86) / 15) ** 2)) * ramp(nz, 25, -5)
    nape = ramp(nz, 12, -16) * ramp(depth, 40, 65) * ramp(depth, 145, 112)
    for _ in range(8):
        P += (neighbor_mean(P[0]) - P[0]) * nape[:, None] * 0.52
    # Smooth the lateral neck silhouette through the mastoid region.
    nape_side = (
        ramp(abs(nx), 14, 26)
        * ramp(nz, 36, 13)
        * ramp(depth, 49, 66)
        * ramp(depth, 139, 116)
    )
    P[:, :, 0] += (
        np.sign(nx)
        * nape_side
        * (
            2.8 * np.exp(-(((depth - 80) / 10) ** 2))
            - 1.6 * np.exp(-(((depth - 103) / 12) ** 2))
        )
    )
    for _ in range(6):
        P += (neighbor_mean(P[0]) - P[0]) * nape_side[:, None] * 0.40
    # Shallow paired sternocleidomastoid ridges converge at the base of
    # the neck. Use rest coordinates to preserve the folds through smiles.
    cx, cy, cz = P[0].T.copy()
    height = -cy
    across = abs(cx - 2)
    anterior = ramp(cz, -24, 12) * ramp(height, 94, 110) * ramp(cz, 52, 36)

    def neck_landmarks(x, h):
        # Both detail scales follow the same curved muscle and bone paths.
        center = x - 2
        lateral = abs(center)
        tendon = 30 - 0.47 * (h - 98) + 0.0018 * (h - 117) ** 2 + 0.026 * center
        clavicle = 155 - 0.15 * lateral - 0.0012 * lateral**2 + 0.021 * center
        return lateral - tendon, h - clavicle

    line, offset = neck_landmarks(cx, height)
    band = np.exp(-(((line) / 7.8) ** 2)) * ramp(height, 157, 139)
    notch = np.exp(-(((height - 149) / 8) ** 2) - (across / 8) ** 2)
    clavicle = np.exp(-(((offset) / 4.4) ** 2)) * ramp(across, 4, 16)
    rise = anterior * (2.0 * band - 2.6 * notch + 1.85 * clavicle)
    P[:, :, 2] += rise
    P[:, :, 0] += rise * (cx - 2) / 48

    def refine_laugh():
        # Carry the soft tissue over the opening jaw without pulling the
        # mouth corners' lateral stretch into the chin.
        x, y, z = P[0].T.copy()
        side = abs(x)
        jaw = ramp(-y, 64, 82) * ramp(z, 8, 44) * groups[1]
        support = ramp(side, 12, 33) * ramp(-y, 44, 72) * ramp(z, 9, 43) * groups[1]
        rest = P[0].copy()
        rest[:, 1] -= 4.1 * ramp(z, 20, 68)
        rest[:, 2] -= 7.9 * ramp(z, 19, 71)
        P[1] += np.maximum(0.69 * jaw, 0.56 * support)[:, None] * (rest - P[1])
        P[1, :, 0] += 0.094 * x * support
        P[1, :, 2] += 3.6 * support
        mask = np.maximum(jaw, support)
        for _ in range(16):
            P[1] += 0.36 * mask[:, None] * (neighbor_mean(P[1]) - P[1])

        X, Y, Z = P[1].T.copy()
        lip = ramp(Z, 56, 72) * ramp(-y, 44, 55) * ramp(-y, 83, 71)
        distance = abs(X - 1.2)
        upper = ramp(-Y, 65, 51)
        P[1, :, 1] += lip * (
            1.1 * upper * np.exp(-((distance / 11) ** 2))
            + 0.4 * ramp(distance, 10, 29)
            + 0.6
            + 2.1 * (1 - upper)
        )
        P[1, :, 0] -= 0.097 * (X - 1.2) * lip
        P[1, :, 2] += lip * (0.8 * upper - 0.45)
        corner = (
            np.exp(-(((distance - 27) / 13) ** 2) - ((y + 58) / 24) ** 2)
            * ramp(Z, 32, 63)
            * ramp(side, 9, 19)
        )
        P[1, :, 1] += 2.25 * corner
        P[1, :, 2] -= 1.4 * corner

        # Round the lower lip, keeping the opening tucked behind its rim.
        rim = np.exp(
            -(((Y + 71 + 0.015 * distance**2) / 6) ** 2) - (distance / 19) ** 2
        ) * ramp(Z, 66, 79)
        P[1, :, 2] += 0.55 * rim
        P[1, :, 1] += 0.6 * rim
        cheek = ramp(side, 17, 38) * ramp(-y, 17, 47) * ramp(z, 8, 42) * groups[1]
        for _ in range(32):
            P[1] += 0.45 * cheek[:, None] * (neighbor_mean(P[1]) - P[1])

        chin = ramp(-y, 70, 91) * ramp(z, 36, 66)
        P[1, :, 1] += chin * 2.6
        P[1, :, 0] += chin * x * 0.07
        P[1, :, 2] += (
            np.exp(-(((y + 77) / 8) ** 2) - (x / 22) ** 2) * ramp(z, 60, 75) * 1.6
        )

    def shape_laugh_profile():
        x, y, z = P[0].T
        X, Y, Z = P[1].T.copy()
        r = abs(X - 1.3)
        # Restore cheek volume below the lifted corners.
        outer = groups[1] * ramp(z, 3, 42) * ramp(-y, 25, 62)
        fullness = outer * np.exp(-(((y + 69) / 26) ** 2)) * ramp(abs(x), 14, 40)
        P[1, :, 0] += x * 0.067 * fullness
        P[1, :, 2] += 1.3 * fullness
        soft = outer * np.maximum(ramp(r, 17, 35), ramp(-Y, 70, 88))
        for _ in range(18):
            P[1] += 0.39 * soft[:, None] * (neighbor_mean(P[1]) - P[1])
        # Sweep the lip corners back along the arch.
        mouth = ramp(-y, 43, 56) * ramp(-y, 84, 69) * ramp(Z, 49, 73)
        P[1, :, 2] -= mouth * (1.6 * ramp(r, 7, 25) + 0.4)
        P[1, :, 0] -= mouth * (X - 1.3) * 0.048
        P[1, :, 1] += mouth * (0.45 * ramp(r, 15, 25) - 0.3)
        P[1, :, 1] -= 0.7 * groups[8] * ramp(Z, 20, 61)
        skin = (
            groups[1]
            * ramp(z, 10, 50)
            * ramp(-y, 17, 49)
            * np.maximum(ramp(r, 17, 33), ramp(-Y, 71, 83))
        )
        for _ in range(25):
            P[1] += 0.40 * skin[:, None] * (neighbor_mean(P[1]) - P[1])
        lower = groups[1] * ramp(-Y, 69, 93) * ramp(z, 29, 76)
        P[1, :, 2] += lower * 4.3
        P[1, :, 1] -= lower * 2.4
        P[1, :, 0] += lower * (X - 1) * 0.094
        # Fair the jaw transition across the face/neck boundary.
        border = (
            ramp(-y, 48, 76)
            * ramp(-y, 117, 97)
            * ramp(z, 1, 28)
            * groups[0]
            * np.maximum(ramp(r, 21, 37), ramp(-Y, 76, 88))
        )
        for _ in range(29):
            P[1] += 0.44 * border[:, None] * (neighbor_mean(P[1]) - P[1])
        a, h, d = P[1].T.copy()
        edge = np.exp(-(((h + 52) / 7.4) ** 2)) * ramp(d, 54, 71) * ramp(-y, 41, 50)
        P[1, :, 1] += edge * (
            1.45 * np.exp(-(((a + 13) / 7.5) ** 2))
            + 1.06 * np.exp(-(((a - 14) / 5.5) ** 2))
            - 1.7 * ramp(a, 14, 26)
        )
        P[1, :, 1] -= (
            0.66 * np.exp(-(((h + 71) / 6) ** 2) - (a / 15) ** 2) * ramp(d, 67, 78)
        )
        a, h, d = P[1].T.copy()
        neck = groups[0] * ramp(-h, 72, 93) * ramp(-h, 133, 108)
        P[1, :, 1] += neck * (
            7.8 * np.exp(-(((d - 35) / 19) ** 2))
            - 2.0 * np.exp(-(((d - 65) / 10) ** 2))
        )
        P[1, :, 2] += neck * 1.6 * ramp(d, 37, 59)
        P[1, :, 0] += neck * a * 0.08 * ramp(d, 25, 60)
        P[1, :, 1] += 0.95 * np.exp(-(((h + 71) / 9) ** 2)) * ramp(d, 55, 74)
        a, h, d = P[1].T.copy()
        roundness = (
            ramp(abs(a), 13, 37)
            * ramp(d, 0, 45)
            * np.exp(-(((h + 72) / 23) ** 2))
            * groups[0]
        )
        P[1, :, 0] += a * roundness * 0.065
        P[1, :, 2] += roundness * 1.6

    def sculpt_lips():
        # Solve the paired inner rims in the expression mesh; spread the
        # displacement over the surrounding lip and cheek along mesh edges.
        X, Y, Z = P[1].T.copy()
        upper = (groups[5] > 0.5) & (groups[4] < 0.5)
        lower = (groups[6] > 0.5) & (groups[4] < 0.5)
        rim = upper | lower
        delta = np.zeros_like(P[1])
        center, width = 1.4, 25.55

        def lower_edge(q, v):
            return -54.1 + 1.05 * q - 14.1 * v**1.39

        for arc in (upper, lower):
            ids = np.flatnonzero(arc)
            # Follow connectivity: at the commissures the lip doubles back in X.
            neighbors = {i: set(dst[(src == i) & arc[dst]]) for i in ids}
            ends = [i for i in ids if len(neighbors[i]) == 1]
            if len(ends) != 2:
                raise ValueError("Expected an open GNM lip curve")
            order = [min(ends, key=lambda i: X[i])]
            while len(order) < len(ids):
                (following,) = neighbors[order[-1]].difference(order)
                order.append(following)
            ids = np.array(order)
            u = np.linspace(-1, 1, len(ids))
            s = np.sin(1.485 * u)
            v = np.cos(1.485 * u)
            target = np.column_stack(
                [
                    center + width * s,
                    -54.1 + 0.28 * s + 2.76 * v + 0.57
                    if arc is upper
                    else lower_edge(s, v),
                    60 + (23.5 if arc is upper else 17.7) * v**1.35,
                ]
            )
            delta[ids] = target - P[1, ids]
        move = groups[0] * ramp(-Y, 41, 48) * ramp(-Y, 89, 74) * ramp(Z, 31, 56)
        move[rim] = 0
        for _ in range(70):
            delta += move[:, None] * (neighbor_mean(delta) - delta) * 0.68
        P[1] += delta
        a, h, d = P[1].T.copy()
        # Keep a rounded lower vermilion below the mouth opening.
        q = (a - center) / 22
        roll = ramp(d, 63, 76) * np.exp(-(q**4))
        P[1, :, 1] -= roll * 1.6 * np.exp(-(((h + 73 - 8 * q * q) / 5) ** 2))
        P[1, :, 2] += roll * 1.0 * np.exp(-(((h + 71 - 8 * q * q) / 5) ** 2))
        P[1, :, 1] += roll * 1.15 * np.exp(-(((h + 47 - 1.7 * q * q) / 3.5) ** 2))
        soften = groups[1] * ramp(d, 48, 71) * ramp(-h, 41, 48) * ramp(-h, 83, 72)
        soften[rim] = 0
        for _ in range(10):
            P[1] += soften[:, None] * 0.35 * (neighbor_mean(P[1]) - P[1])
        # Raise the dorsum into the opening. Advance just the tip,
        # keeping the underside inside the jaw.
        for _ in range(9):
            P[1] += groups[8, :, None] * 0.43 * (neighbor_mean(P[1]) - P[1])
        a, h, d = P[1].T.copy()
        tongue = groups[8] * ramp(d, 28, 60)
        P[1, :, 1] += tongue * (
            7.72 - 0.62 * ((a - 2) / 13) ** 2 - 0.016 * (d - 58) ** 2 + 0.21 * (d - 60)
        )
        P[1, :, 2] += tongue * (3.0 + 5.6 * ramp(P[1, :, 1], -75, -67))
        # Roll the tissue along each of the five lower lip rows.
        row = lower.copy()
        visited = row.copy()
        for drop, bulge in [(0, 0), (1.6, 1.5), (3.6, 2.7), (6.1, 2.5), (8.1, 1.35)]:
            a, h, d = P[1].T.copy()
            q = (a - center) / width
            v = np.sqrt(np.maximum(0, 1 - q * q))
            w = row * ramp(v, 0.38, 0.86)
            P[1, :, 1] += w * (lower_edge(q, v) - drop * v - h)
            P[1, :, 2] += w * (60 + (17.7 + bulge) * v**1.35 - d)
            row = (
                (np.bincount(dst[row[src]], minlength=len(row)) > 0)
                & ~visited
                & (groups[6] > 0.5)
            )
            visited |= row
        # The corners tuck into the cheek below its raised pad.
        a, h, d = P[1].T.copy()
        r = abs(a - center)
        fold = np.exp(
            -(((r - 25 + 0.32 * (h + 54)) / 3.8) ** 2) - ((h + 52) / 7.2) ** 2
        )
        pad = np.exp(-(((r - 32) / 8) ** 2) - ((h + 45) / 12) ** 2)
        face = groups[1] * ramp(d, 42, 57)
        P[1, :, 2] += face * (2.4 * pad - 1.12 * fold)
        P[1, :, 1] += face * (1.6 * pad + 1.1 * fold)

    shape_laugh_profile()
    refine_laugh()
    sculpt_lips()

    def round_commissures():
        a, h, d = P[1].T.copy()
        r = abs(a - 1.4)
        joint = (
            groups[0]
            * ramp(r, 13, 23)
            * ramp(r, 36, 27)
            * ramp(d, 42, 58)
            * ramp(-h, 44, 51)
            * ramp(-h, 68, 57)
        )
        P[1, :, 2] += joint * 1.8
        for _ in range(8):
            P[1] += joint[:, None] * 0.63 * (neighbor_mean(P[1]) - P[1])

    round_commissures()

    def shape_lip_roll():
        a, h, d = P[1].T.copy()
        r = abs(a - 1.4)
        lift = (
            groups[0]
            * ramp(d, 43, 60)
            * np.exp(-(((r - 23) / 12) ** 2) - ((h + 55) / 11) ** 2)
        )
        P[1, :, 1] += lift * 1.8
        P[1, :, 0] += lift * (a - 1.4) * 0.078

        # Blend the underside of the lip into the labiomental fold.
        smooth = groups[1] * ramp(d, 60, 74) * ramp(-h, 71, 75) * ramp(-h, 86, 80)
        for _ in range(12):
            P[1] += smooth[:, None] * 0.46 * (neighbor_mean(P[1]) - P[1])
        # Roll the upper lip out of the philtrum. Hollow the crease on the
        # inside of the cheek pad along the direction of the smile.
        u = abs(a - 1.4)
        ridge = (
            np.exp(-(((h + 48 + 0.005 * u * u) / 3.2) ** 2) - (u / 20) ** 4)
            * ramp(d, 61, 75)
            * groups[1]
        )
        P[1, :, 2] += ridge * 0.7
        P[1, :, 1] += ridge * 1.86
        fold = (
            np.exp(-(((u - 18 + 0.92 * (h + 44)) / 4.0) ** 2) - ((h + 44) / 9) ** 2)
            * groups[1]
            * ramp(d, 45, 60)
        )
        P[1, :, 2] -= 1.4 * fold
        # Keep the lower rim rounded across the centre and soften the
        # join where the upper vermilion rolls into the oral cavity.
        roll = groups[1] * ramp(d, 68, 77) * np.exp(-((u / 17) ** 4))
        lip = roll * (
            0.72 * np.exp(-(((h + 73) / 3.5) ** 2))
            + 0.55 * np.exp(-(((h + 49) / 3.2) ** 2))
        )
        for _ in range(5):
            P[1] += lip[:, None] * 0.45 * (neighbor_mean(P[1]) - P[1])
        # Restore a continuous convex roll across the midline.
        x, y, z = P[1].T.copy()
        lip_core = (
            groups[1]
            * np.exp(-(((y + 73) / 4.8) ** 2) - ((x - 1.4) / 9) ** 2)
            * ramp(z, 70, 75)
        )
        for _ in range(10):
            P[1] += lip_core[:, None] * 0.52 * (neighbor_mean(P[1]) - P[1])
        P[1, :, 2] += lip_core * 0.4
        # Lift the malar pad under the closed lids; keep the nose and temples fixed.
        x, y, z = P[1].T.copy()
        pad = (
            groups[1]
            * ramp(z, 38, 65)
            * np.exp(-(((abs(x) - 34) / 16) ** 2) - ((y + 26) / 17) ** 2)
        )
        P[1, :, 2] += pad * 4.1
        P[1, :, 1] += pad * 2.2
        # Follow the same arc as the closed lash strip on both sides of the seam.
        arc = np.exp(-(((abs(x) - 30) / 9.5) ** 2) - (y / 9) ** 2) * ramp(z, 58, 72)
        P[1, :, 1] += 1.26 * arc

    shape_lip_roll()

    def balance_jaw():
        # Continue the cheek into the jaw as one convex form. Pull the corner
        # back into the cheek, leaving room for the lip to turn into the mouth.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        cheek = (
            groups[0]
            * ramp(z, 6, 43)
            * ramp(r, 24, 42)
            * np.exp(-(((y + 51) / 34) ** 2))
        )
        P[1, :, 0] += 0.06 * (x - 1.4) * cheek
        P[1, :, 2] += 2.2 * cheek
        fair = (
            groups[0]
            * ramp(z, 1, 29)
            * ramp(-y, 28, 60)
            * ramp(-y, 117, 99)
            * np.maximum(ramp(r, 24, 40), ramp(-y, 74, 87))
        )
        for _ in range(20):
            P[1] += fair[:, None] * 0.46 * (neighbor_mean(P[1]) - P[1])
        # Let the mandible open down and slightly back. Preserve the
        # philtrum, rather than drawing the upper lip up under the nose.
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        release = (
            ramp(-y, 39, 50) * ramp(-y, 94, 75) * ramp(z, 34, 70) * ramp(u, 43, 21)
        )
        P[1, :, 1] -= release * 4.07
        chin = groups[0] * ramp(-y, 70, 89) * ramp(-y, 108, 91) * ramp(z, 29, 59)
        P[1, :, 2] -= chin * 2.5
        P[1, :, 0] += chin * (x - 1.4) * 0.115
        P[1, :, 1] -= chin * 1.75

    balance_jaw()

    def lift_smile():
        # Cross-section through the philtrum and upper vermilion.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        distance = -y - 0.003 * r * r
        bow = groups[1] * ramp(z, 66, 82) * np.exp(-((r / 18) ** 4))
        P[1, :, 2] += bow * (
            0.85 * np.exp(-(((distance - 50) / 3.4) ** 2))
            - 1.3 * np.exp(-(((distance - 45) / 2.0) ** 2))
        )
        # Form a shallow cup across the lower vermilion, keeping the edges soft.
        lip = groups[1] * ramp(z, 64, 77) * np.exp(-((r / 19) ** 4))
        P[1, :, 2] += lip * (
            1.6 * np.exp(-(((y + 75 - 0.019 * r * r) / 4) ** 2))
            - 1.5 * np.exp(-(((y + 81 - 0.01 * r * r) / 3.8) ** 2))
        )
        # Draw the corners back along the arch. The displacement peaks
        # just behind the lip seam and fades over the surrounding cheek.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        pull = (
            groups[0]
            * ramp(z, 39, 60)
            * np.exp(-(((r - 27) / 11) ** 2) - ((y + 54) / 12) ** 2)
        )
        P[1, :, 0] += pull * (x - 1.4) * 0.079
        P[1, :, 1] += pull * 1.75
        P[1, :, 2] -= pull * 2.56
        # Raise a soft crescent just below the lashes.
        height = y + 7 + 0.024 * (r - 31) ** 2
        crescent = (
            groups[1]
            * ramp(z, 38, 63)
            * np.exp(-((height / 5.8) ** 2) - ((r - 31) / 14) ** 4)
        )
        mid = (
            groups[1]
            * ramp(z, 40, 65)
            * np.exp(-(((r - 37) / 14) ** 2) - ((y + 27) / 17) ** 2)
        )
        P[1, :, 2] += 2.08 * crescent + 1.4 * mid
        P[1, :, 1] += 0.85 * crescent + 3.1 * mid
        P[1, :, 2] -= (
            1.7
            * np.exp(-(((r - 19) / 8) ** 2) - ((y + 28) / 13) ** 2)
            * ramp(z, 60, 73)
        )

    lift_smile()

    def finish_profile():
        # Round the wing transition and preserve nasal length in both poses.
        for pose in P:
            a, h, d = pose.T.copy()
            tip = ramp(d, 84, 101) * np.exp(-(((h + 34) / 14) ** 2))
            pose[:, 2] -= tip * 2.65
            rim = ramp(d, 82, 90) * np.exp(
                -(((h + 38) / 5.0) ** 2) - ((abs(a) - 9) / 5.2) ** 2
            )
            for _ in range(4):
                pose += rim[:, None] * 0.43 * (neighbor_mean(pose) - pose)
        # Carry the soft cheek around the sides of the chin. Smooth only the
        # visible tissue, locking the vermilion, nose opening and ear.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        side = (
            groups[1]
            * ramp(r, 20, 36)
            * ramp(z, 5, 32)
            * np.exp(-(((y + 72) / 17) ** 2))
        )
        P[1, :, 0] += side * (x - 1.4) * 0.082
        P[1, :, 2] += side * 1.65
        P[1, :, 1] -= side * 1.7
        plane = (
            groups[1]
            * np.exp(-(((r - 15) / 6.0) ** 2) - ((y + 36) / 7.8) ** 2)
            * ramp(z, 68, 80)
        )
        for _ in range(14):
            P[1] += (side * 0.48 + plane * 0.28)[:, None] * (neighbor_mean(P[1]) - P[1])
        # Blend the lower cheeks across the body of the jaw. Keep the
        # mental crease and the chin tip out of the smoothing mask.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        jaw = (
            groups[0]
            * ramp(z, 4, 40)
            * ramp(-y, 56, 75)
            * ramp(-y, 111, 97)
            * ramp(r, 12, 29)
        )
        for _ in range(18):
            P[1] += jaw[:, None] * 0.52 * (neighbor_mean(P[1]) - P[1])
        P[1, :, 0] += 0.052 * x * jaw
        P[1, :, 1] -= 2.1 * jaw
        # Roll the nasal tip up around the bridge with the laugh.
        nasal = groups[0] * ramp(z, 80, 93) * ramp(-y, 13, 34) * ramp(-y, 49, 41)
        P[1, :, 1] += nasal * 0.85
        P[1, :, 2] += nasal * 0.52
        P[:, :, 0] += np.sign(P[0, :, 0]) * auricle * 2.9
        P[:, :, 2] += auricle * 1.7

    finish_profile()

    def round_inner_lip():
        # Fit the final lower rim to a continuous parabola, distributing
        # the correction over adjacent rows to avoid a pinch at the midline.
        x, y, z = P[1].T.copy()
        u = x - 1.4
        rim = (groups[6] > 0.5) & (groups[4] < 0.5)
        delta = np.zeros_like(P[1])
        delta[rim, 1] = -72.4 + 0.020 * u[rim] ** 2 + 0.033 * u[rim] - y[rim]
        delta[rim, 2] = 79.1 - 0.033 * u[rim] ** 2 - z[rim]
        weight = (
            groups[0]
            * ramp(abs(u), 22, 11)
            * ramp(z, 62, 74)
            * ramp(-y, 55, 67)
            * ramp(-y, 83, 74)
        )
        for _ in range(12):
            delta[~rim] = neighbor_mean(delta)[~rim]
        P[1] += weight[:, None] * delta
        P[1, :, 1] -= groups[8] * (-0.48 + 2.4 * ramp(z, 75, 54))

    round_inner_lip()

    def fit_three_quarter_contours():
        for pose in P:
            x, y, z = pose.T.copy()
            r = abs(x)
            temple = ramp(r, 23, 46) * ramp(z, 6, 54) * ramp(-y, -4, 16) * ramp(
                -y, 50, 19
            ) + 0.58 * ramp(r, 23, 46) * ramp(z, 6, 54) * ramp(-y, 1, 29) * ramp(
                -y, 95, 47
            )
            pose[:, 2] -= temple * 4.8
            pose[:, 0] -= 0.021 * x * temple
            base = (
                ramp(r, 31, 55)
                * ramp(z, -72, -20)
                * ramp(z, 64, 6)
                * ramp(y, -89, -47)
                * ramp(y, 51, 0)
            )
            ear = base
            pose[:, 2] += ear * 13
            pose[:, 0] -= np.sign(x) * ear * 2.5
            line = -y - (48 + 0.78 * z)
            inset = (
                np.exp(-(((line - 10) / 13) ** 2)) * ramp(z, -18, 18) * ramp(z, 72, 46)
            )
            pose[:, 0] -= x * inset * 0.16
            pose[:, 2] -= inset * 3.2
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        central = ramp(z, 31, 72) * ramp(r, 47, 23) * ramp(-y, 0, 30)
        P[1, :, 1] += central * (
            4.55 - 3.55 * ramp(-y, 54, 72) - 7.5 * ramp(-y, 74, 94)
        )
        P[1, :, 2] += central * (3.1 - 3.4 * ramp(-y, 54, 73) + 1.35 * ramp(-y, 77, 94))
        # Keep the lip corners high and increase the depth of the lower arch.
        P[1, :, 1] += (
            groups[0]
            * np.exp(-(((r - 26) / 8) ** 2) - ((y + 52) / 10) ** 2)
            * ramp(z, 40, 60)
            * 1.02
        )
        P[1, :, 1] += groups[8] * ramp(z, 38, 62) * 2.15
        P[1, :, 2] += groups[8] * ramp(z, 38, 62) * 2.45
        P[1, :, 0] += groups[8] * ramp(z, 38, 62) * (x - 1) * 0.21
        # Raise the tongue's back, recessing the tip at the lip.
        P[1, :, 1] += groups[8] * ramp(z, 32, 59) * ramp(z, 75, 51) * 2.3
        P[1, :, 2] += groups[8] * ramp(z, 35, 60) * ramp(z, 74, 56) * 3.8
        # Malar and nasal contour
        P[1, :, 2] += (
            ramp(z, 80, 92) * np.exp(-(((y + 37) / 6) ** 2) - ((r - 9) / 7) ** 2) * 1.6
        )
        P[1, :, 1] += (
            ramp(z, 80, 92) * np.exp(-(((y + 37) / 6) ** 2) - ((r - 9) / 7) ** 2) * 1.27
        )
        P[1, :, 0] -= (
            x * 0.04 * groups[0] * ramp(z, 34, 68) * ramp(-y, 44, 70) * ramp(r, 21, 39)
        )
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 65, 78)
            * np.exp(-(((y + 51) / 5) ** 2))
            * ramp(r, 26, 9)
            * 0.85
        )
        P[1, :, 0] -= x * 0.12 * ramp(-y, 72, 90) * ramp(z, 43, 66)
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 50, 75)
            * ramp(r, 29, 10)
            * np.exp(-(((y + 56) / 7) ** 2))
            * 1.75
        )
        P[1, :, 2] -= (
            groups[0]
            * ramp(z, 56, 77)
            * ramp(r, 26, 13)
            * np.exp(-(((y + 61) / 9) ** 2))
            * 1.65
        )
        # Rebalance the zygomatic arch and the ear root.
        for pose in P:
            x, y, z = pose.T.copy()
            ear = (
                ramp(abs(x), 31, 54)
                * ramp(z, -42, -9)
                * ramp(z, 44, 15)
                * ramp(y, -77, -41)
                * ramp(y, 37, 0)
            )
            pose[:, 2] += ear * 4.2
            pose[:, 1] -= ear * 3.05
        x, y, z = P[1].T.copy()
        r = abs(x)
        malar = ramp(r, 18, 39) * ramp(z, 29, 54) * ramp(-y, 0, 14) * ramp(-y, 79, 42)
        P[1, :, 2] -= malar * 1.2
        P[1, :, 0] -= malar * x * 0.033
        P[1, :, 1] -= ramp(-y, 73, 94) * ramp(z, 47, 65) * 1.3
        P[1, :, 1] += groups[8] * ramp(z, 34, 55) * ramp(z, 75, 55) * 3.4
        P[1, :, 1] += groups[0] * ramp(z, 62, 77) * np.exp(-(((y + 70) / 7) ** 2)) * 0.7
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        P[1, :, 1] += (
            groups[0]
            * ramp(z, 55, 74)
            * ramp(u, 29, 14)
            * np.exp(-(((y + 50) / 6) ** 2))
            * 3.18
        )
        P[1, :, 2] -= (
            groups[0]
            * ramp(z, 49, 70)
            * ramp(u, 7, 24)
            * np.exp(-(((y + 69) / 10) ** 2))
            * 2.25
        )
        # Carry the lid seam, crease and lashes together on closure.
        x, y, z = P[1].T.copy()
        P[1, :, 1] -= (
            ramp(-x, 4, 21)
            * ramp(-x, 54, 43)
            * ramp(z, 47, 64)
            * np.exp(-(((y - 1) / 12) ** 2))
            * 2.08
        )
        # Roll the lip corners into the rising cheek pads.
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        corner = (
            groups[0]
            * ramp(z, 42, 62)
            * np.exp(-(((u - 25) / 9) ** 2) - ((y + 52) / 11) ** 2)
        )
        P[1, :, 1] += corner * 0.96
        P[1, :, 2] -= corner * 1.35
        P[1, :, 0] += corner * (x - 1.4) * 0.025
        pad = ramp(z, 40, 65) * np.exp(-(((u - 33) / 14) ** 2) - ((y + 20) / 13) ** 2)
        P[1, :, 1] += pad * 2.35
        P[1, :, 2] += pad * 1.85
        P[1, :, 1] += groups[0] * ramp(z, 58, 73) * np.exp(-(((y + 69) / 7) ** 2)) * 1.3
        # Open the helix out from the scalp, preserving the stud on the lobe.
        for pose in P:
            x, y, z = pose.T.copy()
            rim = (
                ramp(abs(x), 51, 67)
                * ramp(y, -49, -25)
                * ramp(z, 36, 18)
                * ramp(z, -28, -8)
            )
            pose[:, 0] += np.sign(x) * rim * 2
            pose[:, 2] += rim * (z - 9) * 0.39
            pose[:, 1] += rim * (y + 25) * 0.13
        # Narrow the transition out of the orbit and retain fullness below it.
        x, y, z = P[1].T.copy()
        upper = ramp(abs(x), 22, 39) * ramp(z, 26, 51) * np.exp(-(((y + 12) / 11) ** 2))
        P[1, :, 2] -= upper * 3.8
        P[1, :, 0] -= upper * 0.039 * x
        P[1, :, 2] += (
            ramp(z, 40, 64)
            * ramp(abs(x), 22, 36)
            * np.exp(-(((y + 34) / 9) ** 2))
            * 1.18
        )
        # Refine the lip roll and tuck the submental plane.
        P[1, :, 2] -= ramp(z, 49, 73) * np.exp(-(((y + 76) / 11) ** 2)) * 1.56
        P[1, :, 1] += ramp(-y, 82, 96) * ramp(z, 34, 60) * ramp(z, 71, 62) * 1.9
        # Restore a continuous descending arc from the commissures.
        x, y, z = P[1].T.copy()
        span = abs(x - 1.4)
        arc = (
            groups[0]
            * ramp(z, 42, 61)
            * np.exp(-(((y + 63) / 8) ** 2) - ((span - 21) / 8) ** 2)
        )
        P[1, :, 1] += arc * 2.3
        P[1, :, 0] -= arc * (x - 1.4) * 0.043
        P[1, :, 2] += arc * 1.18
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 55, 72)
            * np.exp(-(((y + 45) / 5) ** 2) - ((span - 18) / 8) ** 2)
            * 1.0
        )
        P[1, :, 1] -= ramp(-y, 87, 96) * ramp(z, 55, 70) * 0.82
        P[1, :, 1] += groups[8] * ramp(z, 52, 70) * 0.82
        P[1, :, 2] -= (
            ramp(z, 50, 73)
            * ramp(-y, 38, 58)
            * ramp(-y, 81, 65)
            * ramp(-x, 5, 16)
            * 1.35
        )
        # Ease the outer lid into the far cheek while retaining the inner canthus.
        x, y, z = P[1].T.copy()
        outer = (
            ramp(-x, 20, 39)
            * ramp(-x, 57, 46)
            * ramp(z, 37, 62)
            * np.exp(-(((y + 1) / 14) ** 2))
        )
        P[1, :, 1] -= outer * 1.12
        P[1, :, 2] -= outer * 2.1
        P[1, :, 0] += outer * 0.75

        # Rotate the closed lid margin into the cheek pad.
        x, y, z = P[1].T.copy()
        u = abs(x)
        orbit = (
            ramp(u, 5, 18)
            * ramp(u, 55, 43)
            * ramp(z, 40, 64)
            * np.exp(-(((y + 1) / 11) ** 2))
        )
        P[1, :, 1] += orbit * np.where(
            x < 0,
            -1.54 * ramp(u, 17, 27) - 0.94 * np.exp(-(((u - 23) / 6) ** 2)),
            1.25 * ramp(u, 25, 38),
        )
        P[1, :, 2] -= orbit * np.where(x < 0, 2.25 * ramp(u, 12, 29), 0)
        P[1, :, 2] -= (
            np.exp(-(((y + 14) / 9) ** 2)) * ramp(-x, 18, 36) * ramp(z, 29, 53) * 3.2
        )
        # Ease the inside of the smile into the cheeks.
        P[1, :, 1] += (
            groups[0] * np.exp(-(((y + 69) / 5) ** 2)) * ramp(z, 58, 75) * -0.58
        )
        P[1, :, 2] += (
            ramp(z, 46, 65)
            * np.exp(-(((y + 61) / 9) ** 2) - ((u - 21) / 9) ** 2)
            * 1.02
        )
        for pose in P:
            x, y, z = pose.T.copy()
            lobe = (
                ramp(abs(x), 46, 61)
                * ramp(z, 34, 19)
                * ramp(z, -23, 2)
                * np.exp(-(((y + 45) / 11) ** 2))
            )
            pose[:, 2] += lobe * 4
            pose[:, 1] += lobe * 2
        x, y, z = P[1].T.copy()
        # Shape the labial contour at the central incisors and lower rim.
        P[1, :, 2] -= (
            ramp(z, 50, 69) * ramp(-x, 5, 19) * np.exp(-(((y + 68) / 9) ** 2)) * 1.52
        )
        P[1, :, 1] += (
            groups[0] * ramp(z, 66, 76) * np.exp(-(((y + 70) / 6) ** 2)) * -0.53
        )
        P[1, :, 1] += groups[8] * ramp(z, 40, 63) * ramp(z, 75, 55) * 1.74
        P[1, :, 1] -= ramp(-y, 87, 96) * ramp(z, 62, 71) * 0.5
        # Soften the alar transition and the blend into the angle of the jaw.
        for pose in P:
            x, y, z = pose.T.copy()
            wing = (
                ramp(z, 80, 90)
                * ramp(z, 100, 96)
                * np.exp(-(((abs(x) - 10) / 5) ** 2) - ((y + 33) / 9) ** 2)
            )
            angle = (
                ramp(abs(x), 38, 53)
                * ramp(z, -19, 6)
                * ramp(z, 49, 22)
                * ramp(-y, 33, 54)
                * ramp(-y, 87, 57)
                * (1 - auricle)
            )
            for _ in range(5):
                pose += (0.34 * wing + 0.58 * angle)[:, None] * (
                    neighbor_mean(pose) - pose
                )
        # Ease the upper lip and round the lower rim beneath the tongue.
        x, y, z = P[1].T.copy()
        upper = (
            groups[0]
            * ramp(z, 58, 76)
            * np.exp(-(((y + 46) / 5) ** 2) - ((abs(x) - 13) / 9) ** 2)
        )
        P[1, :, 1] += upper * 0.94
        P[1, :, 2] -= (
            ramp(-x, 4, 15) * ramp(z, 47, 65) * np.exp(-(((y + 68) / 7) ** 2)) * 1.11
        )
        P[1, :, 1] += ramp(-y, 88, 98) * ramp(z, 47, 61) * 0.3
        P[1, :, 2] += groups[8] * ramp(z, 40, 63) * 0.36
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            ramp(-x, 4, 11) * ramp(z, 42, 64) * np.exp(-(((y + 66) / 8) ** 2)) * 1.55
        )
        P[1, :, 1] -= (
            ramp(x, 11, 21) * ramp(z, 56, 69) * np.exp(-(((y + 61) / 6) ** 2)) * 0.69
        )
        P[1, :, 2] -= (
            np.exp(-(((y + 14) / 8) ** 2)) * ramp(-x, 19, 38) * ramp(z, 29, 54) * 1.08
        )

        # Unroll the lower vermilion along the dental arch. Blend over the
        # entire lip, including the inside rim and the transition to the chin.
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        mouth = ramp(z, 43, 60) * ramp(-y, 39, 48) * ramp(-y, 83, 72)
        roll = np.exp(-(((u - 13) / 10) ** 2) - ((y + 64) / 9) ** 2)
        P[1, :, 2] += mouth * (
            2.33 * roll + 2.54 * np.exp(-(((y + 48) / 6) ** 2)) * ramp(u, 30, 10)
        )
        P[1, :, 1] -= mouth * (
            1.06 * np.exp(-(((y + 46) / 5) ** 2) - ((u - 20) / 7) ** 2)
            + 0.33 * np.exp(-(((y + 65) / 8) ** 2) - ((u - 16) / 7) ** 2)
        )
        P[1, :, 2] += groups[8] * ramp(z, 36, 59) * (-0.8)
        P[1, :, 0] -= mouth * ramp(u, 19, 32) * x * 0.027
        # Round the lobule and blend the mandibular angle into the neck.
        for pose in P:
            x, y, z = pose.T.copy()
            lobe = auricle * ramp(-y, 29, 48)
            pose[:, 2] -= lobe * 3.45
            pose[:, 1] += lobe * (1.55 - 2.4 * ramp(z, 14, 22))
            angle = (
                ramp(abs(x), 30, 51)
                * ramp(z, -31, -7)
                * ramp(z, 54, 15)
                * ramp(-y, 18, 44)
                * ramp(-y, 99, 60)
                * (1 - auricle)
            )
            for _ in range(12):
                pose += 0.55 * angle[:, None] * (neighbor_mean(pose) - pose)
        # Form the turn from the jaw into the throat with a soft ridge
        # above the undercut. Keep the ear cartilage separate.
        for pose in P:
            x, y, z = pose.T.copy()
            edge = -y - (56 + 0.71 * z)
            band = (
                ramp(abs(x), 15, 34) * ramp(z, -9, 11) * ramp(z, 59, 36) * (1 - auricle)
            )
            pose[:, 0] += (
                np.sign(x)
                * band
                * (
                    2.3 * np.exp(-(((edge + 4) / 11) ** 2))
                    - 1.4 * np.exp(-(((edge - 12) / 12) ** 2))
                )
            )
        x, y, z = P[1].T.copy()
        P[1, :, 2] += (
            ramp(abs(x), 19, 29)
            * ramp(z, 40, 59)
            * np.exp(-(((y + 56) / 17) ** 2))
            * 1.45
        )
        P[1, :, 1] += (
            ramp(z, 46, 66) * ramp(x, 6, 18) * np.exp(-(((y + 1) / 12) ** 2)) * 0.21
        )
        # Round the cheek on the zygoma and support the corner of the mouth.
        x, y, z = P[1].T.copy()
        span = abs(x - 1.4)
        cheek = ramp(abs(x), 23, 37) * ramp(z, 24, 56)
        P[1, :, 2] += cheek * (
            2.5 * np.exp(-(((y + 49) / 21) ** 4))
            - 3.27 * np.exp(-(((y + 13) / 9) ** 2))
        )
        rim = ramp(z, 45, 65) * ramp(-y, 36, 46) * ramp(-y, 76, 63)
        P[1, :, 1] += rim * (
            0.71 * np.exp(-(((span - 13) / 7) ** 2) - ((y + 45) / 5) ** 2)
            - 1.97 * ramp(span, 19, 29) * np.exp(-(((y + 46) / 5) ** 2))
        )
        P[1, :, 2] += rim * (
            1.65 * np.exp(-(((y + 55) / 9) ** 2) - ((span - 15) / 9) ** 2)
            - 2.15 * ramp(span, 16, 26) * np.exp(-(((y + 58) / 6) ** 2))
        )
        P[1, :, 2] += groups[8] * ramp(z, 47, 69) * 0.9
        for pose in P:
            x, y, z = pose.T.copy()
            pose[:, 2] += (
                ramp(abs(x), 55, 67)
                * ramp(z, -20, -1)
                * ramp(z, 26, 9)
                * np.exp(-(((y + 13) / 11) ** 2))
                * 2.23
            )
        # Fair the cheek-lid junction and the curved return into the mouth.
        x, y, z = P[1].T.copy()
        r = abs(x - 1.4)
        junction = (
            ramp(abs(x), 14, 28) * ramp(z, 33, 65) * np.exp(-(((y + 13) / 8) ** 2))
        )
        corner = (
            ramp(r, 14, 23)
            * ramp(r, 40, 32)
            * ramp(z, 41, 58)
            * np.exp(-(((y + 51) / 9) ** 2))
            * groups[0]
        )
        for _ in range(6):
            P[1] += (0.56 * junction + 0.41 * corner)[:, None] * (
                neighbor_mean(P[1]) - P[1]
            )
        P[1, :, 2] += (
            np.exp(-(((y + 5) / 8) ** 2)) * ramp(-x, 12, 22) * ramp(z, 48, 69) * 1.6
        )
        P[1, :, 2] += (
            groups[0]
            * ramp(z, 52, 70)
            * np.exp(-(((y + 65) / 9) ** 2) - ((r - 12) / 7) ** 2)
            * 1.64
        )
        # Carry a narrower neck forward into the collar. Keep the jaw fixed.
        for pose in P:
            x, y, z = pose.T.copy()
            neck = ramp(-y, 85, 127) * ramp(z, 62, 26) * ramp(-y, 145, 122)
            pose[:, 2] += neck * 10
            pose[:, 0] -= x * neck * 0.052
        x, y, z = P[1].T.copy()
        rim = ramp(z, 49, 69) * np.exp(-(((y + 67) / 8) ** 2))
        P[1, :, 2] += rim * 1.65 * groups[0]
        P[1, :, 1] += groups[8] * ramp(z, 35, 54) * ramp(z, 76, 54) * 1.48
        P[1, :, 2] -= (
            np.exp(-(((y + 14) / 6) ** 2)) * ramp(-x, 13, 25) * ramp(z, 42, 64) * 2.18
        )
        P[1, :, 2] += (
            ramp(-x, 25, 34) * np.exp(-(((y + 55) / 11) ** 2)) * ramp(z, 35, 58) * 1.45
        )
        # Blend the chin into the cheek rather than pinching below the lip.
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            np.exp(-(((y + 84) / 7) ** 2)) * ramp(-x, 5, 16) * ramp(z, 42, 66) * 0.12
        )
        P[1, :, 2] += (
            ramp(-x, 11, 24) * ramp(z, 51, 69) * np.exp(-(((y + 51) / 7) ** 2)) * 0.21
        )
        P[1, :, 1] -= (
            np.exp(-(((y + 45) / 5) ** 2) - ((abs(x) - 19) / 6) ** 2)
            * ramp(z, 57, 71)
            * 0.68
        )
        # Relax the turn of the lower lip towards the molars. Pull the
        # tongue back under the incisors so the vermilion stays visible.
        x, y, z = P[1].T.copy()
        span = abs(x - 1.4)
        P[1, :, 2] -= groups[8] * ramp(z, 45, 73) * 0.24
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 53, 69)
            * np.exp(-(((span - 15) / 8) ** 2) - ((y + 64) / 7) ** 2)
            * 1.33
        )
        P[1, :, 2] += (
            groups[0]
            * ramp(z, 46, 61)
            * np.exp(-(((y + 56) / 8) ** 2) - ((span - 23) / 6) ** 2)
            * 0.62
        )
        P[1, :, 2] -= (
            groups[0]
            * ramp(z, 53, 73)
            * np.exp(-(((y + 66) / 7) ** 2) - ((span - 10) / 7) ** 2)
            * 0.61
        )
        P[1, :, 2] += (
            np.exp(-(((y + 6) / 6) ** 2)) * ramp(-x, 11, 24) * ramp(z, 39, 63) * 0.96
        )
        # Maintain a curved commissure as the jaw opens.
        x, y, z = P[1].T.copy()
        corner = ramp(z, 49, 64) * np.exp(
            -(((abs(x - 1.4) - 24) / 6) ** 2) - ((y + 50) / 6.5) ** 2
        )
        P[1, :, 1] -= corner * np.tanh((y + 50) / 3) * (-0.76)
        P[1, :, 2] -= corner * 1.32
        P[1, :, 2] += (
            groups[0]
            * ramp(z, 47, 69)
            * np.exp(-(((y + 55) / 6) ** 2) - ((x + 18) / 9) ** 2)
            * 1.35
        )
        P[1, :, 0] -= groups[8] * ramp(z, 46, 67) * 1.26
        # Curl the back edge of the helix away from the concha, then
        # ease the attachment into the scalp and under the earlobe.
        for pose in P:
            x, y, z = pose.T.copy()
            rim = (
                ramp(abs(x), 49, 66)
                * ramp(z, 19, -8)
                * ramp(z, -40, -18)
                * ramp(y, -51, -28)
                * ramp(y, 18, -8)
            )
            pose[:, 2] -= rim * 8.35
            pose[:, 1] += rim * ramp(y, -24, -8) * 3.5
            hollow = (
                ramp(abs(x), 29, 47)
                * ramp(z, 28, 9)
                * ramp(z, -28, -8)
                * np.exp(-(((y + 51) / 8) ** 2))
                * (1 - auricle)
            )
            pose[:, 0] -= np.sign(x) * hollow * 2.6
        # Let the open lip turn around the teeth without a pointed notch.
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        bend = (
            groups[0]
            * ramp(z, 43, 55)
            * np.exp(-(((u - 25) / 6) ** 2) - ((y + 51) / 7) ** 2)
        )
        for _ in range(11):
            P[1] += 0.58 * bend[:, None] * (neighbor_mean(P[1]) - P[1])
        P[1, :, 2] += bend * 1.4
        P[1, :, 1] += (
            groups[0]
            * ramp(z, 49, 66)
            * np.exp(-(((u - 11) / 5) ** 2) - ((y + 46) / 5) ** 2)
            * 0.75
        )
        x, y, z = P[1].T.copy()
        u = abs(x - 1.4)
        opening = groups[0] * ramp(z, 45, 60)
        P[1, :, 1] -= (
            opening * np.exp(-(((u - 20) / 8) ** 2) - ((y + 60) / 6) ** 2) * 1.75
        )
        P[1, :, 2] -= (
            opening * np.exp(-(((u - 19) / 6) ** 2) - ((y + 59) / 6) ** 2) * 1.35
        )
        P[1, :, 1] -= (
            opening * np.exp(-(((u - 22) / 5) ** 2) - ((y + 46) / 4) ** 2) * 0.88
        )
        # Seat the tongue behind the lip and carry the lower rim into the corner.
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= groups[8] * ramp(z, 46, 70) * 1.58
        P[1, :, 1] -= groups[8] * ramp(z, 57, 43) * 1.08
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 50, 68)
            * np.exp(-(((y + 47) / 4) ** 2) - ((x - 2) / 12) ** 2)
            * 0.54
        )
        P[1, :, 2] -= (
            groups[0]
            * ramp(z, 43, 63)
            * np.exp(-(((y + 56) / 6) ** 2) - ((abs(x - 1.4) - 23) / 6) ** 2)
            * 1.04
        )
        # Round the tongue laterally beneath the arch and recess its midline.
        x, y, z = P[1].T.copy()
        P[1, :, 1] -= (
            groups[8]
            * ramp(z, 35, 59)
            * (ramp(-x, 0, 14) * 3.2 + 0.7 * np.exp(-(((x - 0.6) / 1.6) ** 2)))
        )
        # Soften the labial shelf and ease the turn across the lower teeth.
        x, y, z = P[1].T.copy()
        zone = groups[0] * ramp(z, 49, 67)
        P[1, :, 2] += (
            zone
            * ramp(-x, 5, 18)
            * ramp(-x, 30, 23)
            * np.exp(-(((y + 57) / 12) ** 2))
            * 1.45
        )
        P[1, :, 1] -= zone * np.exp(-(((x - 17) / 9) ** 2) - ((y + 65) / 6) ** 2) * 1.7
        P[1, :, 2] -= zone * np.exp(-(((x - 25) / 6) ** 2) - ((y + 56) / 6) ** 2) * 1.54
        for _ in range(5):
            P[1] += (
                zone * 0.45 * np.exp(-(((y + 74) / 7) ** 2) - ((x - 3) / 20) ** 4)
            )[:, None] * (neighbor_mean(P[1]) - P[1])
        for pose in P:
            x, y, z = pose.T.copy()
            lobe = auricle * ramp(-y, 31, 44)
            pose[:, 1] -= lobe * 2.05
            pose[:, 2] += lobe * 1.45
            pose[:, 0] += np.sign(x) * lobe * 1.17
            neck = ramp(-y, 96, 116) * ramp(z, 43, 28) * ramp(-y, 149, 130)
            pose[:, 2] -= neck * 2.2
        for pose in P:
            x, y, z = pose.T.copy()
            edge = (
                ramp(abs(x), 44, 56)
                * ramp(-y, 34, 48)
                * ramp(-y, 61, 53)
                * ramp(z, 23, 14)
                * ramp(z, -16, -3)
            )
            for _ in range(8):
                pose += 0.49 * edge[:, None] * (neighbor_mean(pose) - pose)
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            ramp(-x, 29, 39)
            * ramp(z, 34, 53)
            * (
                1.34 * np.exp(-(((y + 50) / 10) ** 2))
                + 0.61 * np.exp(-(((y + 16) / 9) ** 2))
            )
        )
        P[1, :, 2] += (
            groups[0]
            * ramp(-x, 6, 15)
            * ramp(-x, 27, 22)
            * ramp(z, 54, 71)
            * np.exp(-(((y + 51) / 6) ** 2))
            * 2.5
        )
        for pose in P:
            x, y, z = pose.T.copy()
            earTip = auricle * ramp(-y, 37, 48) * np.exp(-(((z - 12) / 10) ** 2))
            pose[:, 1] -= earTip * 1.14
            pose[:, 0] += earTip * np.sign(x) * 1.42
        x, y, z = P[1].T.copy()
        P[1, :, 2] += (
            groups[0]
            * np.exp(-(((y + 52) / 5) ** 2) - ((x + 24) / 5) ** 2)
            * ramp(z, 48, 69)
            * 1.9
        )
        P[1, :, 1] -= groups[8] * ramp(z, 65, 49) * 0.78
        # Preserve the neck width in front while moving the nape beneath the skull.
        for pose in P:
            x, y, z = pose.T.copy()
            support = ramp(-y, 99, 131) * ramp(-y, 161, 135) * ramp(z, 64, 25)
            pose[:, 2] += support * (5 + 8 * ramp(z, 5, -23))
            earball = auricle * np.exp(-(((z - 13) / 8) ** 2) - ((y + 44) / 7) ** 2)
            pose[:, 0] += np.sign(x) * earball * 3
            pose[:, 1] -= earball * 0.55
        x, y, z = P[1].T.copy()
        returnLip = (
            groups[0]
            * ramp(z, 51, 70)
            * np.exp(-(((x + 23) / 5) ** 2) - ((y + 51) / 7) ** 2)
        )
        P[1, :, 0] += returnLip * 1.05
        P[1, :, 2] += returnLip * 0.54
        # Soften the upper lip tubercle without closing the inner rim.
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            np.exp(-(((y + 44) / 4) ** 2) - ((x - 2) / 7) ** 2) * ramp(z, 84, 92) * 1.3
        )
        P[1, :, 2] += (
            ramp(z, 39, 62) * ramp(-x, 29, 37) * np.exp(-(((y + 16) / 8) ** 2)) * 0.46
        )
        # Fill the small concavity between the cheek and the back of the jaw.
        for pose in P:
            x, y, z = pose.T.copy()
            fullness = (
                np.exp(-(((y + 66 + 0.55 * z) / 14) ** 2))
                * ramp(z, -21, 1)
                * ramp(z, 55, 36)
                * ramp(abs(x), 16, 42)
            )
            pose[:, 0] += np.sign(x) * fullness * 2.65
        # Tuck the back of the shoulder under the ribbed collar.
        for pose in P:
            x, y, z = pose.T.copy()
            tuck = ramp(-y, 102, 150) * ramp(z, 8, -38)
            pose[:, 2] += tuck * 16
            pose[:, 0] -= x * tuck * 0.11
        # Smooth the transition into the trapezius across the coarse posterior rings.
        for pose in P:
            x, y, z = pose.T.copy()
            nape = ramp(-y, 100, 118) * ramp(-y, 171, 146) * ramp(z, 14, -14)
            for _ in range(10):
                pose += 0.47 * nape[:, None] * (neighbor_mean(pose) - pose)
        # Seat the tongue below the arch, keeping its sides against the molars.
        x, y, z = P[1].T.copy()
        P[1, :, 1] -= groups[8] * (1.82 + 2.16 * ramp(z, 69, 54))
        P[1, :, 2] += groups[8] * ramp(z, 53, 67) * 2.35
        # Fair the jaw line at the masseter, preserving the menton and the lip seam.
        for pose in P:
            x, y, z = pose.T.copy()
            jaw = (
                ramp(-y, 46, 66)
                * ramp(-y, 100, 84)
                * ramp(abs(x), 25, 39)
                * ramp(z, -12, 12)
                * (1 - auricle)
            )
            for _ in range(11):
                pose += 0.51 * jaw[:, None] * (neighbor_mean(pose) - pose)
            pose[:, 0] -= np.sign(x) * jaw * 0.08
        # The lip rolls over the front incisors as a continuous shallow arch.
        x, y, z = P[1].T.copy()
        dx = x - 1.4
        front = groups[0] * ramp(z, 62, 81)
        P[1, :, 1] += (
            front
            * np.exp(-(((y + 47) / 4.1) ** 2))
            * (
                0.79 * np.exp(-((dx / 5.6) ** 2))
                - 0.42 * np.exp(-(((abs(dx) - 12) / 6) ** 2))
            )
        )
        P[1, :, 1] += front * np.exp(-(((y + 71) / 7) ** 2)) * 1.45
        P[1, :, 2] += front * np.exp(-(((y + 73) / 6) ** 2)) * 1.2
        # Spread the lower facial mass around the mandible. Ease both cheeks
        # forward at the lip corners, away from the commissure itself.
        x, y, z = P[1].T.copy()
        rounding = (
            groups[0]
            * ramp(z, 6, 31)
            * ramp(abs(x), 9, 32)
            * np.exp(-(((y + 81) / 14) ** 2))
        )
        P[1, :, 0] += np.sign(x) * rounding * 2.7
        P[1, :, 2] += rounding * 0.46
        P[1, :, 1] += ramp(z, 26, 58) * np.exp(-(((y + 94) / 17) ** 2)) * 0.22
        P[1, :, 1] += (
            groups[0] * ramp(z, 51, 69) * np.exp(-(((y + 69) / 10) ** 2)) * 0.56
        )
        P[1, :, 0] += (
            groups[0]
            * np.sign(x)
            * ramp(z, 41, 61)
            * np.exp(-(((y + 53) / 12) ** 2) - ((abs(x) - 25) / 9) ** 2)
            * 1.8
        )
        # Round the visible cornea while keeping its contact with both lids.
        for pose in P:
            x, y, z = pose.T.copy()
            d2 = (x - np.where(x > 0, 29.4, -30.1)) ** 2 + (y - 0.95) ** 2
            cap = 77.25 + np.sqrt(np.maximum(0, 14**2 - d2)) - 14
            pose[:, 2] += (
                groups[13] * ramp(z, 63, 71) * ramp(d2, 155, 30) * 0.73 * (cap - z)
            )
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            ramp(-x, 8, 21) * ramp(z, 36, 58) * np.exp(-(((y + 83) / 8) ** 2)) * 1.54
        )
        # Plump the outside of the rolled lip up to its insertion into the cheek.
        x, y, z = P[1].T.copy()
        arch = -y - 68.5 + 0.018 * (x - 1.4) ** 2
        P[1, :, 2] += (
            groups[0] * ramp(z, 60, 74) * np.exp(-(((arch - 3.8) / 4) ** 2)) * 1.36
        )
        P[1, :, 2] += groups[8] * ramp(z, 49, 68) * 1.02
        P[1, :, 1] += groups[8] * ramp(z, 69, 53) * 1.48
        P[1, :, 2] += (
            ramp(z, 41, 65)
            * ramp(abs(x), 15, 30)
            * np.exp(-(((y + 12) / 11) ** 2))
            * 0.53
        )
        # Taper the underside into the floor of the mouth. Only the dorsal
        # surface can project over the lower dental arch.
        x, y, z = P[1].T.copy()
        floor = groups[8] * ramp(-y, 66, 78)
        P[1, :, 2] -= floor * 9
        P[1, :, 1] += floor * 2.6
        # Keep the closed lids on the outside of the rounded corneas.
        x, y, z = P[1].T.copy()
        rad = (x - np.where(x > 0, 29.4, -30.1)) ** 2 + (y - 0.95) ** 2
        shell = 63.25 + np.sqrt(np.maximum(0, 14**2 - rad))
        lid = (groups[32] + groups[33]) * ramp(z, 61, 71) * ramp(rad, 168, 74)
        P[1, :, 2] += lid * np.logaddexp(0, (shell + 0.93 - z) * 2.5) / 2.5
        # Keep a round chin in profile without pushing the cheek past the far lip.
        x, y, z = P[1].T.copy()
        P[1, :, 2] -= (
            ramp(-x, 10, 20)
            * ramp(z, 40, 59)
            * (
                0.85 * np.exp(-(((y + 81) / 8) ** 2))
                + 0.67 * np.exp(-(((y + 21) / 23) ** 2))
            )
        )
        P[1, :, 1] -= (
            groups[0]
            * ramp(z, 65, 80)
            * np.exp(-(((y + 47) / 3.5) ** 2))
            * (
                0.53 * np.exp(-(((x - 1) / 6) ** 2))
                - 0.31 * np.exp(-(((x - 15) / 5) ** 2))
            )
        )
        # Lift the dorsal surface toward the molars with a soft central groove.
        x, y, z = P[1].T.copy()
        dorsum = groups[8] * ramp(-y, 71, 63) * ramp(z, 34, 51)
        P[1, :, 1] += dorsum * (1.55 + 0.78 * ramp(x, -5, 10))
        P[1, :, 2] += dorsum * 1.2

    fit_three_quarter_contours()

    # Fair the roll below the laughing lip without pulling the contact edge
    # or the inner cavity. Keep the relaxed pose as the texture reference.
    x, y, z = P[1].T.copy()
    apron = (
        groups[1]
        * ramp(z, 64, 76)
        * np.exp(-((x / 19) ** 4) - ((y + 76 - 0.018 * x * x) / 5) ** 2)
    )
    for _ in range(7):
        P[1, :, 2] += 0.45 * apron * (neighbor_mean(P[1])[:, 2] - P[1, :, 2])

    px, py, pz = sample(P[0]).T
    u, v = 149 - pz, 119 - py
    jaw = edge(np.clip(u, 75, 155))
    im = np.asarray(Image.open(args.references / refs[0]).convert("RGB"), float)
    q = sample(uv[0])
    x, y, z = sample(V[0]).T

    # The left brow in the frontal painting is covered by the fringe.
    # Transfer the unobstructed brow in the same atlas, below the hairline.
    # Blend sampled colours, never coordinates. Interpolating UVs here
    # dragged a strip of the fringe through the moving upper eyelid.
    def frontal(u, v, source=im):
        return np.stack(
            [
                map_coordinates(ch, [v - 0.5, u - 0.5], order=1, mode="nearest")
                for ch in source.transpose(2, 0, 1)
            ],
            1,
        )

    fx, fy = q.T
    mirror = ramp(fy, 121, 115) * ramp(fx, 150, 140)
    rgb = frontal(fx, fy)
    rgb += (frontal(293 - fx, fy - 2) - rgb) * mirror[:, None]
    sock, tongue, gums, teeth, eyes, bottom = sample(groups[[7, 8, 9, 10, 13, 12]].T).T
    # Remove the fringe's cast shadow from the right orbit and cheek.
    # Estimate only the broad colour deficit from the unobstructed side;
    # keep the local freckles and lid edges, and leave the globe untouched.
    diffuse = gaussian_filter(im, (3, 3, 0))
    deficit = frontal(294 - fx, fy - 1.5, diffuse) - frontal(fx, fy, diffuse)
    mask = ramp(fx, 146, 135) * ramp(fy, 110, 121) * ramp(fy, 195, 168)
    mask *= (1 - mirror) * (1 - ramp(eyes, 0, 0.4))
    mask *= 1 - ramp(fy, 141, 171) * ramp(fx, 107, 133)
    mask *= 1 - 0.42 * ramp(fy, 147, 182)
    rgb += np.clip(deficit, 0, [81, 66, 54]) * mask[:, None]
    alpha = ramp(z, 36, 68) * ramp(abs(x), 71, 51) * ramp(y, 69, 31)
    alpha *= 1 - ramp(y, 16, 40) * ramp(17 - x, 5, 38)
    # Do not bake the hair behind the jaw onto the side of the cheek.
    alpha *= 1 - ramp(-y, 39, 70) * ramp(abs(x), 39, 56)
    # The frontal crop also contains fringe at the temples.
    alpha *= 1 - ramp(abs(x), 47, 61) * ramp(y, -18, 12)
    alpha *= 1 - ramp(y, 22, 36) * ramp(-x, 1, 27)
    # Discard dark strands at the edge of the fringe, keeping brows and lashes.
    alpha *= ramp(q[:, 1], 85, 97)
    alpha *= 1 - ramp(q[:, 0], 192, 201) * ramp(q[:, 1], 127, 99)
    alpha *= 1 - ramp(abs(x), 42, 54) * ramp(y, -9, 8)
    alpha *= 1 - (1 - mirror) * ramp(q[:, 1], 119, 114) * ramp(
        q[:, 0], 160, 151
    ) * ramp(rgb[:, 0], 165, 104)
    alpha *= 1 - ramp(y, 6, 15) * ramp(abs(x), 15, 8)
    alpha *= 1 - ramp(abs(x), 21, 12) * ramp(y, 15, 23)
    alpha *= 1 - (1 - mirror) * ramp(q[:, 1], 104, 95) * ramp(q[:, 0], 166, 159)
    base = np.tile([220.0, 159, 122], (len(X), 1))
    base[teeth > 0.4] = [239, 221, 205]
    base[gums > 0.4] = [156, 75, 62]
    base[sock > 0.4] = [74, 26, 21]
    base[eyes > 0.4] = [219, 198, 181]
    alpha = np.where((eyes + teeth + sock + gums + tongue) > 0.4, 1, alpha)
    alpha *= ramp(-y, 110, 95)
    alpha *= 1 - ramp(-y, 67, 95) * ramp(abs(x), 16, 43)
    pixels = base + (rgb - base) * alpha[:, None]
    pixels[(sock > 0.25) | (gums > 0.25) | (bottom > 0.25)] = [45, 15, 14]
    inside = tongue > 0.25
    # Darken the median groove, retain warm bounce around the tip.
    groove = np.exp(-(((px[inside] - 0.6) / 1.04) ** 2)) * ramp(pz[inside], 72, 56)
    pixels[inside] = (
        (1 - 0.15 * groove[:, None])
        * np.array([194, 103, 92])
        * (0.21 + 0.73 * ramp(pz[inside], 51, 70)[:, None])
    )
    # Radial iris detail belongs to the globe, independent of lid motion.
    globe = eyes > 0.5
    ix = px[globe] - np.where(px[globe] > 0, 29.4, -30.1)
    iy = py[globe] - 0.95
    radius = np.hypot(ix, iy) * 1.05
    angle = np.arctan2(iy, ix)
    fibers = 0.071 * np.sin(29 * angle + radius) + 0.055 * np.cos(
        51 * angle - 0.7 * radius
    )
    amber = (
        ramp(radius, 2.8, 4.2)
        * ramp(radius, 7.1, 5.3)
        * (0.34 + 0.66 * ramp(iy, 3, -5) + fibers)
    )
    iris = np.array([31, 16, 12]) + amber[:, None] * [85, 54, 27]
    iris += (np.array([16, 10, 10]) - iris) * ramp(radius, 3.25, 2.7)[:, None]
    # A compact window reflection with a softer surrounding bloom.
    reflection = ((ix - 2.25) / 1.04) ** 2 + ((iy - 1.79) / 0.84) ** 2
    gleam = 0.33 * np.exp(-0.46 * reflection) + 0.96 * np.exp(-1.5 * reflection)
    gleam += 0.79 * np.exp(-(((ix - 3.76) / 0.45) ** 2) - ((iy - 1.80) / 0.44) ** 2)
    gleam += 0.095 * np.exp(-(((ix + 2.9) / 1.07) ** 2) - ((iy + 3.65) / 0.52) ** 2)
    iris += (255 - iris) * np.minimum(gleam, 1)[:, None]
    pixels[globe] += (iris - pixels[globe]) * ramp(radius, 7.64, 6.9)[:, None] * 0.94
    # Projected eye pigment must stay on the eyeball. The foreground
    # lower lid travels across the iris and needs its own warm skin tone.
    orbit = sample((groups[32] + groups[33])[:, None])[:, 0]
    lid = orbit * ramp(abs(px), 13, 18) * ramp(abs(px), 47, 42) * ramp(pz, 59, 68)
    margin = -5.2 + 0.018 * (abs(px) - 28) ** 2
    lower_lid = lid * ramp(py, margin - 2.3, margin + 0.35) * ramp(py, 3, 0)
    rim = ramp(py, margin - 1.7, margin + 0.65)
    pigment = np.array([196, 139, 115]) - rim[:, None] * [60, 47, 39]
    pixels += (pigment - pixels) * lower_lid[:, None]
    # Neutralize only the bright, low-chroma sclera spill below the
    # tear line, leaving the cheek and lower lash shadows intact.
    spill = lid * ramp(py, margin - 5, margin - 2) * ramp(py, 1, -2)
    spill *= ramp(rgb[:, 0] - rgb[:, 1], 66, 34) * ramp(rgb[:, 1], 105, 146)
    pixels += (np.array([181, 118, 95]) - pixels) * spill[:, None]
    # Soften the two dots left by the painted inner corner below the fold.
    corner = np.exp(-(((abs(px) - 16.1) / 2.1) ** 2) - ((py + 5.4) / 2.4) ** 2) * lid
    pixels += (np.array([208, 138, 105]) - pixels) * corner[:, None]
    lower = (
        orbit
        * ramp(pz, 54, 66)
        * np.exp(-(((py + 8) / 3.9) ** 2) - ((abs(px) - 31) / 14) ** 4)
    )
    pixels += (np.array([208, 138, 106]) - pixels) * lower[:, None] * 0.57
    # Soften the tear duct while retaining its narrow rim.
    duct = np.exp(-(((abs(px) - 19) / 2.4) ** 2) - ((py + 2.6) / 1.94) ** 2)
    duct *= ramp(pz, 56, 70) * ramp(pixels[:, 0], 170, 83) * (1 - ramp(eyes, 0.1, 0.5))
    pixels += (np.array([189, 114, 92]) - pixels) * duct[:, None] * 0.63
    # Use local relief for the folds, not a projected photograph of
    # unrelated folds, earrings and sideburns on both sides of the head.
    ear_surface = sample(auricle[:, None])[:, 0]
    smooth = P[0].copy()
    for _ in range(10):
        smooth += 0.55 * (neighbor_mean(smooth) - smooth)
    fold = sample((abs(P[0, :, 0]) - abs(smooth[:, 0]))[:, None])[:, 0]
    tone = np.array([221, 149, 115]) + np.clip(fold, -2.5, 1.5)[:, None] * [23, 29, 21]
    bowl = np.exp(-(((pz - 10) / 6) ** 2) - ((py + 24) / 8) ** 2)
    tone -= bowl[:, None] * [38, 41, 35]
    tone -= ramp(py, -48, -25)[:, None] * [12, 11, 8]
    pixels += (tone - pixels) * ear_surface[:, None]
    # Feather the transition below the jaw into the neck.
    under = (
        ramp(v, jaw - 3, jaw + 6)
        * ramp(v, jaw + 32, jaw + 14)
        * ramp(u, 85, 112)
        * ramp(u, 161, 145)
        * ramp(abs(px), 9, 30)
    )
    pixels += (np.array([230, 174, 139]) - pixels) * under[:, None] * 0.68
    cheek = (
        ramp(u, 83, 112)
        * ramp(u, 157, 139)
        * ramp(v, 126, 165)
        * ramp(v, jaw + 4, jaw - 12)
        * ramp(abs(px), 20, 40)
    )
    pixels += (np.array([243, 180, 141]) - pixels) * cheek[:, None] * 0.31
    blush = np.exp(-(((abs(px) - 37) / 17) ** 2) - ((py + 21) / 12) ** 2) * ramp(
        pz, 46, 70
    )
    pixels += (np.array([242, 124, 103]) - pixels) * (0.17 * blush[:, None])
    # A warm occlusion gradient beneath the jaw and the neckline.
    # Object-space detail crosses UV seams and is shared by both poses.
    throat = sample(neck[:, None])[:, 0]
    h = -py
    side = abs(px - 2)
    front = ramp(pz, -26, 15)
    shade = ramp(h + 0.36 * side, 131, 99) * front
    shade *= 0.68 + 0.32 * np.exp(-((side / 24) ** 2))
    hem = ramp(h + 0.19 * side, 154, 165)
    colour = (
        np.array([228, 168, 130])
        - shade[:, None] * [61, 55, 40]
        - hem[:, None] * [27, 29, 24]
    )
    # Mild occlusion beside the muscle and above the clavicles.
    line, offset = neck_landmarks(px, h)
    muscle = np.exp(-((line / 6.6) ** 2)) - 1.25 * np.exp(-(((line - 9) / 7.5) ** 2))
    hollow = np.exp(-(((h - 148) / 6.7) ** 2) - (side / 8.8) ** 2)
    bone = np.exp(-((offset / 3.6) ** 2)) - 0.88 * np.exp(-(((offset + 6) / 5.4) ** 2))
    relief = (
        7 * muscle * ramp(h, 98, 117) * ramp(h, 155, 139)
        + 10 * bone * ramp(side, 4, 15)
        - 19 * hollow
    )
    colour += (relief * front)[:, None] * [0.86, 1, 0.92]
    # Keep a soft reflected colour along the underside of the jaw.
    bounce = np.exp(-(((h - 109) / 14) ** 2) - ((side - 27) / 17) ** 2) * front
    colour += bounce[:, None] * [6, 1, 0]
    region = throat > 0
    coords = np.array([px[region], py[region], pz[region]])
    rng = np.random.default_rng(302)

    def variation(scale):
        field = rng.standard_normal((48, 48, 48))
        return map_coordinates(field, coords / scale, order=1, mode="grid-wrap")

    warmth = variation(11) * 2.0 + variation(3.5) * 1.3
    fine = variation(0.82) * 2.1 + variation(1.58) * 0.95
    colour[region] += warmth[:, None] * [0.5, 1, 1.2] + fine[:, None]
    pixels += (colour - pixels) * throat[:, None]
    # Fade projected portrait marks that stretch across the lateral jaw.
    sidewall = (
        ramp(abs(px), 30, 42) * ramp(-py, 42, 59) * ramp(pz, 29, 58) * ramp(-py, 88, 70)
    )
    pixels += (np.array([220.0, 159, 122]) - pixels) * sidewall[:, None] * 0.8
    # Continue the soft flush and speckling onto the underpainted sides.
    malar = (
        ramp(pz, 31, 58)
        * ramp(abs(px), 17, 29)
        * np.exp(-(((abs(px) - 42) / 17) ** 2) - ((py + 22) / 15) ** 2)
    )
    rng = np.random.default_rng(348)
    selected = malar > 0.01
    sx, sy, sz = sample(P[1]).T
    mx = (0.5 * (px + sx) - 0.24 * np.sign(px) * (sz - 66))[selected]
    my = (0.5 * (py + sy))[selected]
    speckles = np.zeros_like(mx)
    for side in (-1, 1):
        for cx, cy, radius in zip(
            rng.normal(36, 11, 78), rng.normal(-22, 7, 78), rng.uniform(0.34, 0.96, 78)
        ):
            hit = (abs(mx - side * cx) < 2) & (abs(my - cy) < 2)
            speckles[hit] += np.exp(
                -((mx[hit] - side * cx) ** 2 + (my[hit] - cy) ** 2) / radius**2
            )
    pixels[selected] += malar[selected, None] * (
        [1, -2, -1] - speckles[:, None] * [29, 34, 28]
    )
    # Small, object-attached variations below the blush and over the
    # chin. Protect the lash margin and mouth from added pigmentation.
    flesh = (
        sample(groups[1, :, None])[:, 0]
        * ramp(pz, 14, 42)
        * ramp(-py, 6, 20)
        * ramp(-py, 100, 81)
    )
    flesh *= np.maximum(ramp(abs(px), 22, 35), ramp(-py, 47, 36))
    pixels += rng.standard_normal(len(px))[:, None] * flesh[:, None] * [2.1, 2.4, 2.3]
    # A line from the original closed lips stretches into the open
    # mouth. Replace it with a gradient around the inner lower rim.
    lx, ly, lz = sample(P[1]).T
    r = abs(lx - 1.4)
    drop = -ly - 68.2 + 0.020 * r * r + 0.033 * (lx - 1.4)
    lip = (
        sample(groups[6, :, None])[:, 0]
        * ramp(r, 25, 14)
        * ramp(lz, 60, 75)
        * ramp(drop, 5, 1)
    )
    vermilion = np.array([129, 46, 43]) + ramp(drop, -1.4, 2.9)[:, None] * [87, 77, 64]
    pixels += lip[:, None] * 0.88 * (vermilion - pixels)
    # Carry the vermilion out around the arch, including the far corner.
    turn = sample(groups[6, :, None])[:, 0] * ramp(lz, 56, 69)
    distance = -ly - 70.3 + 0.015 * r * r
    red = np.array([153, 61, 56]) + ramp(distance, -0.2, 4.8)[:, None] * [59, 57, 50]
    pixels += (red - pixels) * turn[:, None] * 0.57 * ramp(distance, 6.2, 3)[:, None]
    corner = (
        ramp(-lx, 15, 23)
        * ramp(-lx, 33, 26)
        * ramp(lz, 59, 68)
        * np.exp(-(((ly + 52) / 5) ** 2))
    )
    pixels += (np.array([194, 95, 77]) - pixels) * corner[:, None] * 0.29
    # Shade the rolling edge all the way around both corners.
    band = -ly - 68.5 + 0.018 * (lx - 1.4) ** 2
    edge = sample(groups[0, :, None])[:, 0] * ramp(r, 30, 24) * ramp(lz, 57, 71)
    gloss = np.exp(-(((band - 3.1) / 0.89) ** 2) - ((lx - 8) / 6) ** 2)
    pigment = np.array([164, 58, 51]) + ramp(band, 0, 5)[:, None] * [53, 55, 41]
    pixels += (
        (pigment - pixels)
        * (edge * ramp(band, -1, 1) * ramp(band, 8, 4))[:, None]
        * 0.49
    )
    pixels += (edge * gloss)[:, None] * [39, 39, 35]
    pixels += (
        np.exp(-(((ly + 65) / 1.8) ** 2) - ((lx - 4) / 7) ** 2)
        * ramp(lz, 62, 72)
        * tongue
    )[:, None] * [27, 23, 20]
    # Taper reflected light across the curved lower lip.
    glint = np.exp(-(((drop - 3.65) / 0.76) ** 2) - ((lx - 7) / 5.7) ** 2) * lip
    pixels += glint[:, None] * [31, 31, 26]
    # Continue the brow beyond the soft end of the frontal crop with
    # a tapered arc. Its coordinates live in the atlas for both poses.
    arch = abs(lx)
    offset = ly - (23.6 - 0.024 * (arch - 29) ** 2)
    width = 2.05 - 1.56 * ramp(arch, 31, 50)
    brow_tail = (
        ramp(arch, 32, 42)
        * ramp(arch, 50, 47)
        * ramp(lz, 47, 60)
        * np.exp(-((offset / width) ** 2))
    )
    pixels += (np.array([67, 36, 26]) - pixels) * brow_tail[:, None] * 0.86
    # Remove the flat, projected nostril shadow below the physical opening.
    wing = ramp(pz, 82, 88) * np.exp(
        -(((abs(px) - 8.5) / 5.1) ** 4) - ((py + 39) / 4.8) ** 4
    )
    pixels += (np.array([212, 143, 112]) - pixels) * wing[:, None] * 0.87
    # Warm the inside of the smile and deepen its upper recess.
    inner = (sock > 0.25) | (gums > 0.25) | (bottom > 0.25)
    pixels[inner] = np.array([44, 14, 10]) + ramp(-ly[inner], 54, 73)[:, None] * [
        39,
        12,
        11,
    ]
    # The template separates inner skin from the visible nose rim.
    # Solve for a smooth depth with the exterior held at zero, so the
    # passage tapers inward without moving the bridge, tip or alae.
    x, y, z = P[0].T
    inside = (
        (groups[0] > 0.5)
        & (groups[1] < 0.5)
        & (abs(x) < 15)
        & (y > -45)
        & (y < -27)
        & (z > 80)
    )
    passage = np.zeros(len(x))
    for _ in range(40):
        passage = inside * (
            1 + np.bincount(src, weights=passage[dst], minlength=len(x)) / count
        )
    passage /= max(1, passage.max())
    P[:, :, 1] += 3.7 * passage
    P[:, :, 2] -= 2.6 * passage
    for pose in P:
        for _ in range(3):
            pose[inside] += 0.57 * (neighbor_mean(pose) - pose)[inside]
    # Compress the rim vertically, maintaining an open nasal passage.
    for pose, center in zip(P, (-38.5, -32.5)):
        x, y, z = pose.T.copy()
        ala = (
            ramp(z, 80, 87)
            * ramp(z, 99, 94)
            * np.exp(-(((abs(x) - 7) / 6) ** 4) - ((y - center) / 5.5) ** 2)
        )
        pose[:, 1] -= (0.34 if center == -38.5 else 0.86) * ala * (y - center)
    # Bake recessed warm walls and occlusion into the shared atlas.
    depth = sample(passage[:, None])[:, 0]
    shade = ramp(depth, 0, 0.37)
    wall = (
        np.array([116, 68, 52])
        + (np.array([98, 49, 39]) - np.array([116, 68, 52]))
        * ramp(depth, 0.14, 0.65)[:, None]
    )
    pixels += (wall - pixels) * shade[:, None]

    # Project local material detail from the three-quarter study into the
    # shared rest atlas. Keep the fringe, contour and mouth cavity out.
    study = args.references / "YuiIII-Right45-Side.png"
    if study.exists():
        sheet = np.asarray(Image.open(study).convert("RGB"), float)
        tx = 367.5 + 2.626 * (abs(lx) - lz)
        ty = 309.75 - 3.715 * ly

        def detail_at(a, b):
            return np.stack(
                [
                    map_coordinates(
                        ch,
                        [
                            (b + 75) * len(ch) / 1168.728,
                            (a + 265) * ch.shape[1] / 1168.728,
                        ],
                        order=1,
                        mode="nearest",
                    )
                    for ch in sheet.transpose(2, 0, 1)
                ],
                1,
            )

        ear = detail_at(tx + 1, ty - 1)
        region = (
            ear_surface
            * ramp(ty, 334, 364)
            * ramp(tx + ty * 0.48, 655, 678)
            * ramp(ty, 472, 449)
            * ramp(tx, 466, 490)
            * ramp(tx, 591, 567)
        )
        # Contact shadow where the lobule turns under the cheek.
        recess = (
            ramp(abs(px), 30, 47)
            * ramp(pz, 20, 8)
            * ramp(pz, -25, -8)
            * np.exp(-(((py + 52) / 7) ** 2))
            * (1 - ear_surface)
        )
        pixels -= recess[:, None] * [42, 39, 31]
        pixels += (ear - pixels) * region[:, None] * 0.88
        brow = detail_at(tx, ty)
        region = (
            ramp(tx, 166, 184)
            * ramp(tx, 339, 321)
            * ramp(ty, 200, 215)
            * ramp(ty, 193 + (tx - 230) * 0.43, 203 + (tx - 230) * 0.43)
            * ramp(ty, 274, 260)
            * ramp(lz, 55, 67)
        )
        pixels += (brow - pixels) * region[:, None] * 0.93
        cheek = (
            ramp(lz, 51, 66)
            * ramp(tx, 180, 215)
            * ramp(tx, 398, 350)
            * ramp(ty, 325, 350)
            * ramp(ty, 441, 399)
        )
        pixels += (brow - pixels) * cheek[:, None] * 0.52
        # Use the rim vertices rather than a luminance threshold to
        # distinguish reflected light on the tongue from lower lip skin.
        roll = (
            sample(groups[5, :, None])[:, 0] * ramp(lz, 65, 78) * ramp(abs(lx), 25, 12)
        )
        pixels += (np.array([205, 117, 94]) - pixels) * roll[:, None] * 0.31

        # Recover fine pigment variation while preserving the underlying lighting.
        smooth = gaussian_filter(sheet, (3, 3, 0))
        sheet -= smooth
        pigment = detail_at(tx, ty)
        grain = (
            ramp(ty, 330, 354)
            * ramp(ty, 658, 576)
            * ramp(tx, 118, 172)
            * ramp(tx, 449, 392)
            * ramp(lz, 28, 55)
        )
        grain *= (
            ramp(ty, 419, 450) * ramp(tx, 269, 292)
            + ramp(ty, 450, 419)
            + ramp(ty, 605, 635) * ramp(tx, 292, 269)
        )
        pixels += np.clip(pigment, -13, 9) * grain[:, None] * 0.35
        # Wrap a warm shadow beneath the lobe, into the mandibular angle.
        under = (
            ramp(abs(lx), 23, 43)
            * ramp(lz, -15, 0)
            * ramp(lz, 53, 36)
            * np.exp(-(((ly + 56 + 0.54 * lz) / 10) ** 2))
            * (1 - ear_surface)
        )
        pixels -= under[:, None] * [5, 4, 2]
        around = (
            ramp(abs(lx), 42, 51)
            * ramp(lz, 23, 10)
            * ramp(lz, -12, 1)
            * np.exp(-(((ly + 51) / 6) ** 2))
            * (1 - ear_surface)
        )
        pixels -= around[:, None] * [44, 39, 32]
    # Soften the painted V-shaped reflection, preserving the lip roll.
    bow = py + 60.6 - 0.0048 * px**2
    lower = (
        ramp(pz, 75, 81)
        * ramp(abs(px), 19, 10)
        * ramp(bow, -0.25, -2.7)
        * ramp(bow, -10, -6.2)
    )
    pixels += (np.array([208, 114, 92]) - pixels) * (0.64 * lower)[:, None]
    dew = np.exp(-(((px - 7.8) / 1.83) ** 2) - ((bow + 3.65) / 0.57) ** 2)
    pixels += (lower * dew)[:, None] * [42, 42, 48]
    # Even out dark flecks near the cupid's bow left by the original UV seam.
    cupid = (
        ramp(pz, 75, 81) * ramp(abs(px), 18, 10) * ramp(bow, 0, 1.8) * ramp(bow, 6, 3)
    )
    pixels += (np.array([177, 92, 70]) - pixels) * (0.42 * cupid)[:, None]
    atlas = np.zeros((size, size, 3), np.uint8)
    # Feather the lower lip into the skin under it in both expressions.
    border = (
        ramp(pz, 70, 81) * ramp(abs(px), 21, 12) * ramp(-bow, 5, 8) * ramp(-bow, 14, 10)
    )
    pixels += border[:, None] * 0.34 * (np.array([225, 151, 121]) - pixels)
    atlas[Y, X] = np.clip(pixels, 0, 255)
    # Some template triangles at the tear ducts have zero area before
    # fitting. xatlas maps them to (0,0), shared with the oral cavity.
    # Give the fitted eye corners their own padded texel strip.
    atlas = atlas[tuple(indices)]
    tear = (
        (keys[:, 1:] == 0).all(axis=1) & (P[0, ids, 1] > -15) & (groups[0, ids] > 0.5)
    )
    # Opening the sealed lips exposes previously degenerate triangles.
    # Give them a warm transition from the vermilion into the mouth.
    seam = (
        (keys[:, 1:] == 0).all(axis=1) & (groups[4, ids] > 0.5) & (P[1, ids, 1] < -40)
    )
    pad = 40
    atlas = np.pad(atlas, ((0, 0), (0, pad), (0, 0)), mode="edge")
    atlas[:, size + 4 :] = [165, 105, 89]
    keys[:, 1] *= size / (size + pad)
    keys[tear, 1:] = [(size + 10) / (size + pad), 0.5]
    atlas[:, size + 20 :] = np.linspace([75, 28, 23], [182, 89, 68], 20)
    keys[seam, 1] = (size + 22 + 15 * ramp(P[1, ids[seam], 2], 57, 72)) / (size + pad)
    keys[seam, 2] = 0.5
    # Open the lower lid in the relaxed pose without moving the iris
    # or transferring its painted edge to the moving skin.
    x, y, z = P[0].T.copy()
    orbit = (groups[32] + groups[33]) * ramp(z, 59, 71)
    aperture = (
        orbit
        * np.exp(-(((abs(x) - 30) / 11.8) ** 2))
        * ramp(y, 2, -3)
        * ramp(y, -16, -6)
    )
    P[0, :, 1] -= 1.28 * aperture
    P[0, :, 2] -= 0.6 * aperture
    # The template UV unwrap fragments the two lips across many islands.
    # Give the outer vermilion a continuous planar chart between poses.
    # Reuse the sampled pigments on both sides of the cuts; the internal
    # mouth, corners and all other facial features retain their original UVs.
    # Interpolate at the midpoint of the two poses so the lip rims
    # stay separate. Resolve overlapping samples by depth.
    mesh = rev.reshape(-1, 3).copy()
    lip_faces = (
        (abs(x) < 18) & (abs(y + 61) < 11) & (groups[0] > 0.5) & (z > 85 - 0.028 * x**2)
    )[tri].all(1)
    chart = np.column_stack((96.5 + 4 * x, 96.5 + 2 * (y + P[1, :, 1] + 124)))
    rows, cols, face_id, weights = raster(chart[tri[lip_faces]] - 0.5)
    query = np.einsum("ij,ijk->ik", weights, P[0, tri[lip_faces][face_id]])
    visible = np.argsort(query[:, 2], kind="stable")
    exterior = (
        (abs(px) < 22) & (abs(py + 61) < 15) & (sample(groups[0, :, None])[:, 0] > 0.45)
    )
    smile_y = np.einsum("ij,ij->i", weights, P[1, tri[lip_faces][face_id], 1])
    field = np.column_stack((px, py, pz, 0.52 * ly))[exterior]
    dist, near = cKDTree(field).query(np.column_stack((query, 0.52 * smile_y)), k=6)
    kernel = np.exp(-(dist**2 - dist[:, :1] ** 2) / 0.49**2)
    kernel /= kernel.sum(1, keepdims=True)
    patch = np.zeros((192, 192, 3))
    patch[rows[visible], cols[visible]] = np.einsum(
        "ij,ijk->ik", kernel, pixels[exterior][near]
    )[visible]
    _, nearest = distance_transform_edt(patch[:, :, 0] == 0, return_indices=True)
    patch = patch[tuple(nearest)]
    # The recess of the mouth folds behind the outer corners when open.
    # Dilate exterior colour only; padding from the recess makes dark seams.
    _, xx = np.indices(patch.shape[:2])
    bleed = (abs(xx - 96) > 58) & (patch[:, :, 0] < 120)
    _, fill = distance_transform_edt(bleed, return_indices=True)
    patch = patch[tuple(fill)]
    extra, local = np.unique(mesh[lip_faces], return_inverse=True)
    mesh[lip_faces] = (local + len(ids)).reshape(-1, 3)
    extra_ids = ids[extra]
    lip_uv = np.column_stack((extra_ids, chart[extra_ids] + [0, size]))
    ids = np.concatenate([ids, extra_ids])
    keys[:, 1:] *= [size + pad, size]
    keys = np.vstack([keys, lip_uv])
    keys[:, 1:] /= [size + pad, size + 192]
    atlas = np.pad(atlas, ((0, 192), (0, 0), (0, 0)), mode="edge")
    atlas[size:, :192] = np.clip(patch, 0, 255)
    # Inner walls need a continuous depth ramp even where the sealed
    # mouth has no usable UV area. Split only the cavity side of the rim.
    inside = (groups[7, tri] > 0.5).any(1)
    wall = np.unique(mesh[inside])
    border = np.intersect1d(wall, mesh[~inside])
    remap = np.arange(len(ids))
    remap[border] = len(ids) + np.arange(len(border))
    mesh[inside] = remap[mesh[inside]]
    atlas[size:, 216:344] = np.linspace([42, 12, 11], [152, 58, 47], 128)
    depth = P[1, ids[wall], 2]
    keys = np.vstack([keys, keys[border]])
    keys[remap[wall], 1] = (220 + 119 * ramp(depth, 61, 81)) / (size + pad)
    keys[remap[wall], 2] = (size + 96) / (size + 192)
    ids = np.concatenate([ids, ids[border]])
    Image.fromarray(atlas).save("skin.png")
    keep = V[0, tri, 1].min(1) > -211
    # Replace the template upper arch and omit the lower teeth that
    # intersect the inner cheek in this upper-teeth-only expression.
    keep &= ~np.any((groups[11, tri] + groups[12, tri]) > 0.5, axis=1)
    if not np.isfinite(P).all() or len(P) != 2:
        raise ValueError("Invalid portrait coordinates")
    # GNM v4 semantic regions for local review. Specific labels win at overlaps.
    regions = np.zeros(len(ids), dtype=np.uint8)
    for group in (41, 42, 39, 40, 27, 29, 36, 32, 33, 22, 5, 6, 7, 8, 13):
        regions[groups[group, ids] > 0.5] = group
    with open("head.json", "w") as output:
        json.dump(
            {
                "weld": ids.tolist(),
                "eyeIds": np.flatnonzero(groups[13, ids] > 0.5).tolist(),
                "regions": regions.tolist(),
                "tongueIds": np.flatnonzero(groups[8, ids] > 0.5).tolist(),
                "poses": P[:, ids].reshape(2, -1).round(4).tolist(),
                "tri": mesh[keep].ravel().tolist(),
                "uv": keys[:, 1:].ravel().tolist(),
            },
            output,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("references", type=Path)
    parser.add_argument(
        "--reuse-targets",
        action="store_true",
        help="Reuse this pair's local targets.npz",
    )
    args = parser.parse_args()
    check(
        "head.npz", "89bfb586614cf9baf7afbbe552877d6e96ea9d1877117fb8d01ebca0b0a2fc44"
    )
    for name, height in zip(refs, [319, 318]):
        with Image.open(args.references / name) as im:
            if im.size != (290, height):
                raise ValueError("Expected original Yui crop: " + name)
    if not args.reuse_targets:
        infer()
    fit()
    bake()
