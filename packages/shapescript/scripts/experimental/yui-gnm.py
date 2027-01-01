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
from scipy.ndimage import distance_transform_edt, map_coordinates
from scipy.optimize import least_squares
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
    idx = json.load(open("metadata.json"))["signatures"][0]["tasks"][0]["landmarks"][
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
    # Retain the lobe as the jaw turns under the ear.
    lobe = np.exp(-(((z + 7) / 10) ** 2) - ((y + 43) / 9) ** 2) * ramp(abs(x), 47, 61)
    P[:, :, 0] += 1.7 * np.sign(x) * lobe
    P[:, :, 1] -= 1.9 * lobe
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
    P[1, :, 2] -= groups[13] * 5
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
    # Side reference in the same portrait-space registration as the jaw.
    # Blend the ear and preauricular region into the UVs of the rest pose.
    px, py, pz = sample(P[0]).T
    u, v = 149 - pz, 119 - py
    side = np.asarray(Image.open(args.references / "YuiSide.png").convert("RGB"), float)
    lateral = np.stack(
        [
            map_coordinates(ch, [v - 0.5, u - 0.5], order=1, mode="nearest")
            for ch in side.transpose(2, 0, 1)
        ],
        1,
    )
    jaw = edge(np.clip(u, 75, 155))
    mask = (
        ramp(abs(px), 14, 44)
        * ramp(u, 86, 133)
        * ramp(u, 192, 177)
        * ramp(v, 87, 130)
        * ramp(v, jaw + 22, jaw + 6)
    )
    # Exclude hair above the ear and the narrow sideburn in the side photo.
    mask *= ramp(v, 117, 144) * ramp(u, 135, 149) + (1 - ramp(u, 135, 149)) * ramp(
        v, 150, 171
    )
    mask *= 1 - ramp(u, 148, 157) * ramp(v, 164, 169)
    im = np.asarray(Image.open(args.references / refs[0]).convert("RGB"), float)
    q = sample(uv[0])
    x, y, z = sample(V[0]).T

    # The left brow in the frontal painting is covered by the fringe.
    # Transfer the unobstructed brow in the same atlas, below the hairline.
    # Blend sampled colours, never coordinates. Interpolating UVs here
    # dragged a strip of the fringe through the moving upper eyelid.
    def frontal(u, v):
        return np.stack(
            [
                map_coordinates(ch, [v - 0.5, u - 0.5], order=1, mode="nearest")
                for ch in im.transpose(2, 0, 1)
            ],
            1,
        )

    fx, fy = q.T
    mirror = ramp(fy, 121, 115) * ramp(fx, 150, 140)
    rgb = frontal(fx, fy)
    rgb += (frontal(293 - fx, fy - 2) - rgb) * mirror[:, None]
    sock, tongue, gums, teeth, eyes, bottom = sample(groups[[7, 8, 9, 10, 13, 12]].T).T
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
    pixels[(sock > 0.25) | (gums > 0.25) | (bottom > 0.25)] = [58, 19, 19]
    pixels[tongue > 0.25] = [115, 43, 40]
    mask *= 1 - ramp(u, 156, 177) * ramp(v, 148, 126)
    ear_surface = sample(groups[22, :, None])[:, 0]
    mask *= 1 - ramp(u, 146, 157) * (1 - ear_surface)
    mask *= ramp(lateral[:, 0], 77, 116)
    mask *= 1 - ramp(u, 182, 186)
    pixels += (lateral - pixels) * mask[:, None] * 0.90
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
    throat = sample(neck[:, None])[:, 0]
    pixels += (
        np.array([224, 165, 126]) * (1 - 0.19 * ramp(v, 260, 211)[:, None]) - pixels
    ) * throat[:, None]
    # A soft collar shadow beneath the sweater opening.
    pixels *= 1 - 0.20 * ramp(-py, 141, 169)[:, None] * throat[:, None]
    atlas = np.zeros((size, size, 3), np.uint8)
    atlas[Y, X] = np.clip(pixels, 0, 255)
    Image.fromarray(atlas[tuple(indices)]).save("skin.png")
    keep = V[0, tri, 1].min(1) > -211
    keep &= ~np.any(groups[11, tri] > 0.5, axis=1)
    if not np.isfinite(P).all() or len(P) != 2:
        raise ValueError("Invalid portrait coordinates")
    json.dump(
        dict(
            weld=ids.tolist(),
            poses=P[:, ids].reshape(2, -1).round(4).tolist(),
            tri=rev.reshape(-1, 3)[keep].ravel().tolist(),
            uv=keys[:, 1:].ravel().tolist(),
        ),
        open("head.json", "w"),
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
    for name, height in zip([*refs, "YuiSide.png"], [319, 318, 319]):
        with Image.open(args.references / name) as im:
            if im.size != (290, height):
                raise ValueError("Expected original Yui crop: " + name)
    if not args.reuse_targets:
        infer()
    fit()
    bake()
