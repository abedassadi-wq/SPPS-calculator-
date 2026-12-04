# SPPS Resin Calculator

Offline web app (PWA) for solid-phase peptide synthesis planning. A sticky step nav jumps between the nine stages; each card collapses, with a collapse-all toggle and back-to-top. No account, no server: everything runs in the browser and works offline once loaded.

## What it calculates

1. **Mass balance**: synthesis scale ↔ initial dry resin, theoretical peptide–resin mass, peptide–resin loading, theoretical and expected final unprotected peptide.
2. **Peptide MW from sequence** (optional): protected (Fmoc/tBu) and unprotected MW from the one-letter sequence, with N-terminal (H / Ac) and C-terminal (amide / acid) options.
3b. **Acetylation (capping)**: acetic anhydride + collidine over N steps (equivalents × scale × steps), with their DMF volume.
4. **Cyclization**: iodine by equivalents of the assay-adjusted peptide, and dissolution solvents sized from a required linear-peptide concentration (g/L) and the assay.
5. **Purification**: acetonitrile scaled to the theoretical peptide mass (L per g).

3. **Coupling plan**: driven by the number of residues (filled from the sequence by the "Use these MW values" button, or typed manually). Gives Fmoc-AA and reagent amounts per coupling, a per-amino-acid total (grams of each distinct Fmoc building block, when a sequence is given), the coupling reagents, and DMF totals for the whole campaign — resin swelling, couplings, both wash steps and piperidine. Each step's volume is mL/g resin (default 6); there is always an initial Fmoc removal (e.g. Rink amide).
4. **Cleavage & deprotection (C&D)**: a cleavage cocktail (volumes per g peptide–resin; TFA plus up to five scavengers, each a percent — liquids give mL, solids give grams), a TFA resin wash, the combined peptide–cocktail volume, and antisolvent precipitation (two antisolvents by percent, as a multiple of the peptide–cocktail volume) giving each antisolvent amount and the total precipitation volume, plus antisolvent wash rows after precipitation (per-row blend %, number of washes and volume per wash, relative to the peptide–resin mass) and a neat-TFA total (cocktail + resin wash). The per-step volume fields accept a typed value or a suggested one.
5. **Materials summary**: one table of every material used across the whole process — amino acids, reagents, solvents, cocktail components, antisolvents — each aggregated by name. Amounts above 1000 mL or 1000 g are shown in L or kg (2 decimals). Upload a price CSV (material, cas, price, price_unit of kg/g/L/mL, optional density/currency) to cost the run: each material shows its unit price and cost, with a **Total cost** and **RMC** = total cost ÷ grams of final peptide. Liquids can be priced per litre directly, or per kg using a density. A ready template (`prices-template.csv`) lists every material with its CAS.

Projects can be saved in the browser (localStorage), or exported to a `.json` file and re-loaded later (backup / move between devices). The last inputs are restored automatically. Results can be copied or printed to PDF.

## Formulas

```
Scale (mmol)                 = Initial dry resin (g) × Loading (mmol/g)
Theoretical peptide–resin (g) = Resin (g) + Scale (mmol) × [Protected MW + Resin MW correction] ÷ 1000
Peptide–resin loading         = Scale (mmol) ÷ Theoretical peptide–resin (g)
Expected final peptide (g)    = Scale (mmol) × Unprotected MW × Yield (%) ÷ 100000
```

## Resin MW correction defaults

The correction is the net mass change on attaching the peptide, relative to the protected-peptide MW as you define it. All values are editable.

| Resin | Default (g/mol) | Basis |
|---|---|---|
| Rink Amide (AM, MBHA, PS-PEG), Sieber | −222 | Removal of the resin's Fmoc group. If the protected MW is defined as the C-terminal amide, subtract a further 17.03 (NH₃): ≈ −239.27 |
| Wang | −18.02 | Ester bond, loss of H₂O; protected MW as free C-terminal acid |
| 2-Chlorotrityl chloride | −36.46 | Loss of HCl; protected MW as free acid, loading for the chloride form |
| Custom | 0 | Enter your own |

## Sequence MW conventions

Average residue masses. Side-chain protection: Ser/Thr/Tyr(tBu), Asp/Glu(OtBu), Lys/Trp(Boc), Asn/Gln/His/Cys(Trt), Arg(Pbf). Fmoc-AA building-block MWs are derived from the same data (e.g. Fmoc-Arg(Pbf)-OH 648.78).

### Sequence notation

Paste a **three-letter** sequence (e.g. `H-Ala-Gly-Lys-OH`) or **HELM** (`PEPTIDE1{A.G.[Aib].K}$$$$`) into the import box to convert it. A searchable building-block catalogue (name, code or MW) inserts residues, and chemistry notes flag oxidation-prone residues, aspartimide risk, free cysteines and more. The materials summary exports to CSV.


- One-letter codes, N → C. Spaces, digits, dashes and dots are ignored.
- **Lowercase letter = D-amino acid** (same mass; the building block becomes Fmoc-D-…-OH).
- **Non-natural residues in square brackets**, case-insensitive, optional `D-` prefix: `H[3Pal]E[Tyr(2-Boc-ea)][D-2Nal]G`.
- Or tap the residue buttons under the sequence box (standard residues by three-letter code, non-natural residues by building block). The "D-isomer" switch inserts the D form.

Built-in non-natural residues (bracket name → building block):

| Name | Building block | MW |
|---|---|---|
| `[Pen]` | Fmoc-Pen(Trt)-OH | 613.76 |
| `[Sar]` | Fmoc-Sar-OH | 311.33 |
| `[3Pal]` | Fmoc-3-Pal-OH (3-pyridylalanine) | 388.42 |
| `[2Nal]` | Fmoc-2-Nal-OH (2-naphthylalanine) | 437.49 |
| `[Thp]` | Fmoc-Thp-OH (4-amino-THP-4-carboxylic acid) | 367.40 |
| `[7MeTrp]` | Fmoc-7-MeTrp-OH (7-methyltryptophan) | 440.48 |
| `[Lys(Ac)]` | Fmoc-Lys(Ac)-OH (N6-acetyl-lysine) | 410.46 |
| `[Tyr(2-Boc-ea)]` | Fmoc-Tyr(2-Boc-ea)-OH (O-(2-Boc-aminoethyl)tyrosine) | 546.61 |

Three-letter codes of the standard residues also work in brackets, e.g. `[Ala]`.

**Custom residues**: enter a name, the in-chain residue mass (unprotected) and the MW of the Fmoc building block as purchased. The side-chain protection mass is the difference `building block − residue − H₂O − Fmoc`, so the protected MW and the coupling table both follow from those two numbers.

## Development

- `calc.js`: all calculations (no DOM), shared by the page, the service worker and the tests.
- `i18n.js`: UI strings.
- `app.js`, `index.html`, `styles.css`: UI.
- `service-worker.js`: offline cache, named after `APP_VERSION` in `calc.js`. **Bump `APP_VERSION` on every release** so installed apps pick up the new files.

Run the tests (Node 18+):

```
node --test
```

Run locally:

```
python3 -m http.server 8000
```
