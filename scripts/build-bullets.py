"""Regenerate the bundled marker font with python3 and fontTools."""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path


def glyph(*contours):
    pen = TTGlyphPen(None)
    for points in contours:
        pen.moveTo(points[0])
        for point in points[1:]:
            pen.lineTo(point)
        pen.closePath()
    return pen.glyph()


# Coordinates relative to the centre of the old filled diamond, in 1/1000 em.
# Reverse winding cuts the hole without changing the exterior or advance.
diamond = [(0, 310), (225, 0), (0, -310), (-225, 0)]
diamond_hole = [(0, 208), (151, 0), (0, -208), (-151, 0)]
right = [(-225, 310), (225, 0), (-225, -310)]
# Slightly taper the inner base so font hinting keeps both outer bounds equal.
right_hole = [(-172, 196), (119, 0), (-172, -196), (-158, 0)]
triangle_scale = 0.85
dash = [(-200, 50), (200, 50), (200, -50), (-200, -50)]


def rotate(points):
    return [(-y, x) for x, y in points]


glyphs = {".notdef": glyph()}
metrics = {".notdef": (510, 0)}
cmap = {}
for symbols, outer, inner, scale in [
    ("♦♢", diamond, diamond_hole, 1),
    ("▶▷", right, right_hole, triangle_scale),
    ("–", dash, [], 1),
    ("▲△", rotate(right), rotate(right_hole), triangle_scale),
]:
    # Scale the ink around the original centre, keeping the text column fixed.
    centre = max(x for x, y in outer) + 30
    outline = [(round(x * scale) + centre, round(y * scale) + 290) for x, y in outer]
    hole = [(round(x * scale) + centre, round(y * scale) + 290) for x, y in reversed(inner)]
    for symbol, contours in zip(symbols, [(outline,), (outline, hole)]):
        name = f"uni{ord(symbol):04X}"
        cmap[ord(symbol)] = name
        glyphs[name] = glyph(*contours)
        metrics[name] = (2 * centre, min(x for x, y in outline))

# Draw from the top left, with the baseline and side bearings of the diamond.
# All pieces are 620 units high. The two new crowns use a wider box.
# Keep the notches wide enough to read at roughly 7 x 10 screen pixels.
# Slightly flare the cross and slope the battlements so automatic font
# hinting doesn't snap their horizontal strokes and stretch the silhouettes.
chess = {
    "♚": """M180 0 H270 V75 L369 65 V165 L270 155 V244
            Q450 169 450 298 Q450 345 335 414
            L366 503 L450 550 V620 H0 V550 L84 503 L115 414
            Q0 345 0 298 Q0 169 180 244 V155 L81 165 V65 L180 75 Z""",
    "♛": """M0 80 L131 251 L225 0 L319 251 L450 80
            L379 384 H316 Q319 473 398 515 L450 546 V620
            H0 V546 L52 515 Q131 473 134 384 H71 Z""",
    "♜": """M0 0 H94 V114 L178 128 V0 H272 V128 L356 114 V0 H450 V208
            L345 266 L365 491 L450 539 V620 H0 V539 L85 491
            L105 266 L0 212 Z""",
    "♝": """M225 0 Q419 178 419 263 Q419 341 312 393
            Q323 485 450 535 V620 H0 V535 Q127 485 138 393
            Q31 341 31 263 Q31 222 85 145 L224 284 L283 225
            L138 85 Z""",
    "♞": """M155 0 L245 76 Q450 96 433 383 L420 501
            L450 546 V620 H0 V546 L72 497 Q64 437 183 345
            Q249 294 220 237 L67 331 L0 292 V214 L136 110 Z""",
    "♟": """M225 0 Q287 0 330 43 Q373 86 373 148 Q373 239 288 282
            Q289 443 450 539 V620 H0 V539 Q161 443 162 282
            Q77 239 77 148 Q77 86 120 43 Q163 0 225 0 Z""",
    # Alternate pieces use a stepped base, broad crowns and a collared pawn.
    "\uE000": """M213 0 H297 V62 L380 54 V142 L297 134 V210
                 L510 159 L427 381 L395 414 L418 515 L490 549 V620
                 H20 V549 L92 515 L115 414 L83 381 L0 159
                 L213 210 V134 L130 142 V54 L213 62 Z""",
    "\uE001": """M0 116 L149 251 L280 0 L411 251 L560 116
                 L484 372 L437 416 L457 509 L530 548 V620 H30
                 V548 L103 509 L123 416 L76 372 Z""",
    "\uE002": """M225 0 Q361 0 361 132 Q361 195 298 241
                 L391 257 V315 L305 329 Q306 452 402 502
                 L450 538 V620 H0 V538 L48 502 Q144 452 145 329
                 L59 315 V257 L152 241 Q89 195 89 132 Q89 0 225 0 Z""",
}
# Cut out the centres while retaining the cross, crown tips and battlements.
# Each outline uses exactly the same exterior as the corresponding solid.
chess_holes = {
    "♚": ("♔", """M225 325 Q394 231 394 298 Q394 325 272 387
                  L315 538 L355 571 L225 555 L95 571 L135 538 L178 387
                  Q56 325 56 298 Q56 231 225 325 Z"""),
    "♛": ("♕", """M225 140 L300 338 L269 329 Q249 473 351 571
                  L225 555 L99 571 Q201 473 181 329 L150 338 Z"""),
    "♜": ("♖", """M57 170 L225 189 L393 170 V180 L285 232 L310 520
                  L370 571 L225 555 L80 571 L140 520 L165 232 L57 180 Z"""),
    "♝": ("♗", """M234 83 Q369 208 369 263 Q369 313 252 365
                  Q255 486 365 571 L225 555 L85 571 Q195 486 198 365
                  Q63 315 87 222 L224 355 L351 228 Q326 181 219 98 Z"""),
    "♞": ("♘", """M188 101 L225 132 Q390 145 376 383 L363 514 L386 571
                  L225 555 L72 571 L127 524 Q121 459 223 382 Q319 302 241 161
                  L68 266 L54 245 L185 134 Z"""),
    "♟": ("♙", """M225 52 Q320 60 320 148 Q320 204 244 255
                  Q240 438 366 571 L225 555 L84 571 Q210 438 206 255
                  Q130 204 130 148 Q130 60 225 52 Z"""),
    "\uE000": ("\uE003", """M255 287 L413 248 L364 361 L327 396
                            L362 564 L255 548 L148 564 L183 396 L146 361 L97 248 Z"""),
    "\uE001": ("\uE004", """M280 143 L392 354 L451 306 L371 398
                            L401 564 L280 548 L159 564 L189 398 L109 306 L168 354 Z"""),
    "\uE002": ("\uE005", """M225 58 Q298 58 298 132 Q298 170 246 210
                            L246 316 Q244 468 349 558 H101 Q206 468 204 316
                            L204 210 Q152 170 152 132 Q152 58 225 58 Z"""),
}
for solid, path in chess.items():
    hollow, hole = chess_holes[solid]
    for symbol in (solid, hollow):
        pen = TTGlyphPen(None)
        drawing = TransformPen(pen, (1, 0, 0, -1, 30, 600))
        parse_path(path, drawing)
        if symbol == hollow:
            parse_path(hole, ReverseContourPen(drawing))
        name = f"uni{ord(symbol):04X}"
        cmap[ord(symbol)] = name
        glyphs[name] = pen.glyph()
        # Reserve the same 30 units on both sides, even with zero text gap.
        glyphs[name].recalcBounds(glyphs)
        metrics[name] = (glyphs[name].xMax + 30, 30)

font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap(cmap)
font.setupGlyf(glyphs)
font.setupHorizontalMetrics(metrics)
font.setupHorizontalHeader(ascent=969, descent=-241)
font.setupNameTable({"familyName": "Folio Bullets", "styleName": "Regular"})
font.setupOS2(sTypoAscender=969, sTypoDescender=-241, usWinAscent=969, usWinDescent=241)
font.setupPost()
font.font["head"].created = font.font["head"].modified = 3850070400
font.font.recalcTimestamp = False
font.font.flavor = "woff"
font.save(Path(__file__).resolve().parents[1] / "src/ui/bullets.woff")
