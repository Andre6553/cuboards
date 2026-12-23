# Spice cupboard — how Cuboards calculates the sizes

Plain-English guide. All symbols used in the maths are named below.

---

## Symbols (what each letter means)

| Symbol | Name | Meaning |
|--------|------|---------|
| **W** | Carcass width | Outside width of the cupboard (mm), from the unit size |
| **H** | Carcass height | Outside height of the cupboard (mm), from the unit size |
| **D** | Carcass depth | Outside depth of the cupboard (mm), from the unit size |
| **T** | Board thickness | Melamine / board thickness from job settings (mm), e.g. 16 |
| **C** | Runner side clearance | Gap left on **each** side for the runners (mm). Default **13**. You can change it on the unit |
| **F** | Spice front height | Height of the spice front / back panels (mm). Default **600**, but never taller than **H** |
| **FillerH** | Spice filler height | Fixed height of the two spice fillers. Always **100** mm |

### Sizes Cuboards works out (outputs)

| Symbol | Name | What it is |
|--------|------|------------|
| **FrontW** | Spice front / back width | Width of spice front and spice back |
| **FrontH** | Spice front / back height | Same as **F** |
| **SplitW** | Spice split depth | Cut width of the middle divider (runs with cupboard depth) |
| **SplitH** | Spice split height | Height of the middle divider |
| **BottomW** | Spice bottom width | Same as **FrontW** |
| **BottomD** | Spice bottom depth | Depth of the spice bottom panel |
| **ShelfW** | Spice shelf width | Width of **each** left / right spice shelf |
| **ShelfD** | Spice shelf depth | Depth of each spice shelf (same as **BottomD**) |
| **FillerW** | Spice filler width | Same as **FrontW** |

---

## What a spice cupboard is

A kitchen base unit with mount type **Spice cupboard**.

- It still gets a **normal carcass** (sides, etc.).
- It does **not** get a normal carcass shelf.
- It still gets **normal top fillers** (same idea as a no-shelf floor unit).
- On top of that, Cuboards adds the **spice pull-out parts** listed below.
- Kickplate / feet, doors, handles, etc. follow the usual kitchen-base rules.

You set **F** (spice front height) and **C** (runner side clearance) on the unit. Everything else comes from **W**, **H**, **D**, and **T**.

---

## The formulae (simple English)

### 1. Spice front and spice back (1 of each — same size)

- **FrontW** = W − 2×T − 2×C  
  Meaning: take the outside width, subtract both side boards, then subtract runner clearance on both sides.
- **FrontH** = F  
  Meaning: use your spice front height (capped so it cannot be taller than the cupboard).

Edging: **2 long + 1 short**.  
Material: **shelf material**.

### 2. Spice split — middle divider (1)

- **SplitW** = D − 2×T  
  Meaning: cupboard depth minus the front and back board thickness of the carcass.
- **SplitH** = F − T  
  Meaning: spice front height minus one board thickness.

Edging: **1 long**.  
Material: **shelf material**.

### 3. Spice bottom (1)

- **BottomD** = D − T  
  Meaning: cupboard depth minus one board thickness.
- **BottomW** = FrontW  
  Meaning: same width as the spice front.

Edging: **1 long**.  
Material: **shelf material**.

### 4. Spice shelf left and spice shelf right (1 each)

- **ShelfD** = BottomD  
  Meaning: same depth as the spice bottom.
- **ShelfW** = (FrontW − T) ÷ 2  
  Meaning: take the spice front width, subtract the middle split thickness, then split what is left equally left and right.

Edging: **1 long** each.  
Material: **shelf material**.

### 5. Spice filler left and spice filler right (1 each)

- **FillerH** = 100  
  Meaning: always 100 mm high.
- **FillerW** = FrontW  
  Meaning: same width as the spice front / bottom.

Edging: **2 long**.  
Material: **filler material** (often matches the side boards), not shelf material.

---

## Worked example

**Inputs**

| Symbol | Value |
|--------|-------|
| W | 1100 mm |
| H | 780 mm |
| D | 550 mm |
| T | 16 mm |
| C | 13 mm |
| F | 600 mm |

**Step by step**

1. **FrontW** = 1100 − 2×16 − 2×13 = 1100 − 32 − 26 = **1042**  
2. **FrontH** = **600**  
3. **SplitW** = 550 − 2×16 = **518**  
4. **SplitH** = 600 − 16 = **584**  
5. **BottomD** = 550 − 16 = **534**  
6. **BottomW** = **1042**  
7. **ShelfW** = (1042 − 16) ÷ 2 = **513**  
8. **ShelfD** = **534**  
9. **FillerW** = **1042**  
10. **FillerH** = **100**

**Cut list (spice parts)**

| Part | Size (mm) | Qty |
|------|-----------|-----|
| Spice front | 1042 × 600 | 1 |
| Spice back | 1042 × 600 | 1 |
| Spice split (middle) | 518 × 584 | 1 |
| Spice bottom | 534 × 1042 | 1 |
| Spice shelf (left) | 534 × 513 | 1 |
| Spice shelf (right) | 534 × 513 | 1 |
| Spice filler (left) | 100 × 1042 | 1 |
| Spice filler (right) | 100 × 1042 | 1 |

---

## Defaults Cuboards uses if you do not change them

| Setting | Default |
|---------|---------|
| F (spice front height) | 600 mm, or **H** if the cupboard is shorter than 600 |
| C (runner side clearance) | 13 mm each side |
| FillerH | Always 100 mm |

---

## Where this lives in the app

- Rules: `src/lib/spiceCupboardRules.ts`
- Cut list: `src/lib/calculator.ts` → `calcSpiceCupboard`
- Unit form: “Spice cupboard — cut sizes”
