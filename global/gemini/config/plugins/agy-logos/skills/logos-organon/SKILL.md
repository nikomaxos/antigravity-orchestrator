---
name: logos-organon
description: >-
  Ενεργός ντετερμινιστικός κριτής, Φύλακας AI Κυβερνοεπιθέσεων 6 επιπέδων (με Zero-Skip Hooks & διαμοιρασμένο Claude/Codex CLI MCP),
  αυτόνομος λύτης αποδείξεων (CDCL+RUP SAT, Exact Rat128 Simplex+Farkas/LIA, EUF/QF_BV, Dependent Type Kernel, Code VC Extractor,
  ML-DSA-65 FIPS 204, ForensicElenchos) και μόνιμη μνήμη μάθησης ανά workspace (`Episteme` + `Obelos` Scar-Tissue + μόνιμο `Anabasis`).
---

# ΛΟΓΟΣ Υβριδικό Όργανον (`agy-logos` v0.5.2) — Zero-Skip Λειτουργία & 3 Διακόπτες

Το plugin λειτουργεί με **16 εργαλεία MCP**, **Zero-Skip Lifecycle Hooks** (`hooks.json`: `PreInvocation` + `PreToolUse`), **Υποχρεωτικό Arch & HA Design Gate** και **κοινή μνήμη σε `Claude CLI` / `Codex CLI`**:

1. **Τρεις Ανεξάρτητοι Διακόπτες ON/OFF (`logos_manage_switches` & `logos-switch`):**
   - Κάθε ιδιότητα ελέγχεται ανεξάρτητα (από το UI `[ΛΟΓΟΣ Hybrid Organon](customization://agy-logos)`, μέσω MCP `logos_manage_switches`, ή από τερματικό με `logos-switch`):
     * `logos-switch hooks on|off` — Ενεργοποιεί/απενεργοποιεί τα αυτόματα `PreInvocation` & `PreToolUse` hooks (`zero_skip_hooks`).
     * `logos-switch cli on|off` — Προσθέτει/αφαιρεί το `agy-logos` MCP από τα `~/.claude.json` (`Claude CLI`) και `~/.codex/config.toml` (`Codex CLI`).
     * `logos-switch arch on|off` — Ενεργοποιεί/απενεργοποιεί τον υποχρεωτικό αρχιτεκτονικό/HA/failover έλεγχο σε προτάσεις υποδομής (`arch_design_gate`, ακόμη και σε Plan Mode).
     * `logos-switch all on|off` / `logos-switch status` — Μαζική εναλλαγή ή προβολή κατάστασης.
2. **Αρχή Εργασίας (`logos_query_episteme`):**
   - Κάλεσε `logos_query_episteme` με το `workspace_key` για να λάβεις αναλυτικά `episteme`, `scar_warnings` (ουλές Obelos), και `model_calibrations`.
3. **Επαλήθευση Κώδικα & PQC (`logos_verify_code_contract` / `logos_solve_sat_bv` / `logos_solve_simplex_lia` / `logos_verify_mldsa65`):**
   - Έλεγξε όρια/overflows (`seal_episteme: true` για σφράγιση στο `Episteme`) και μετακβαντικές υπογραφές `ML-DSA-65` (FIPS 204).
4. **Άμυνα AI & Δικανικός Έλεγχος (`logos_ai_cyber_defense` / `logos_forensic_cross_examine`):**
   - Σάρωσε εξωτερικά κείμενα, paths, `SSRF` URIs, honey-tokens (`logos_kodon_...`) και αντιφατικές μαρτυρίες (*Zeno*, *Farkas MUS*, βέλτιστη ερώτηση αποσαφήνισης).
5. **Εποπτεία Deep Reasoning (`logos_anabasis_govern` & `logos_submit_claim` / `logos_retract_obelos`):**
   - Διατηρεί μόνιμο `Anabasis` fuel budget (`anabasis_store.json`) και καταγράφει ουλές αποτυχίας (`Obelos`) ανά workspace.
6. **Διαδραστικό Side Panel (`logos_open_organon`):**
   - Άνοιγμα του `[ΛΟΓΟΣ Hybrid Organon](customization://agy-logos)` για επιθεώρηση μνήμης, λύτες και 1-click toggles.
7. **Τελική Αναφορά Συνεισφοράς (`### 🏛️ Αναφορά Συνεισφοράς ΛΟΓΟΣ`):**
   - Στο τέλος **κάθε** ολοκληρωμένης εργασίας/απάντησης, αναφέρεται συνοπτικά και μόνο βάσει παρατηρημένων εκτελέσεων (`0` επινοημένες κλήσεις· ό,τι δεν παρατηρήθηκε δηλώνεται «μη διαθέσιμο» — όταν `zero_skip_hooks = OFF`, αναφέρονται μόνο τυχόν κλήσεις `logos_*` ή δηλώνεται `Zero-Skip Hooks: OFF`):
     * **Πύλες & Hooks:** ενεργοί διακόπτες (`Zero-Skip Hooks`, `CLI MCP`, `ArchGate`) και τυχόν παρεμβάσεις/φραγές `PreInvocation`/`PreToolUse`.
     * **Εργαλεία MCP & Πορίσματα:** ακριβή `logos_*` εργαλεία/λύτες που κλήθηκαν και τα πορίσματά τους (ή ρητή σημείωση αν δεν χρειάστηκε λύτης).
     * **Μνήμη Workspace (`Episteme` / `Obelos` / `Anabasis`):** ανακλήσεις, σφραγίσεις (`claim_id`, `epoch`), σύνολο/σχετικές ουλές `Obelos` και κατάσταση `Anabasis` (εφόσον παρατηρήθηκε).
