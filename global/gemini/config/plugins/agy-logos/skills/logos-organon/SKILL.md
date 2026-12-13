---
name: logos-organon
description: >-
  Ενεργός ντετερμινιστικός κριτής (v0.6.0, 18 MCP εργαλεία): bwrap Kernel TCB Sandbox, Zero-Trust Solver Bridge (DIMACS/SMT-LIB2),
  Hardcoded HA Topology Verifier, Direct Rust AST VC Extractor, Doxa (TTL) vs Episteme (Sphragis PQC), Passive RC-Decay,
  Φύλακας AI Κυβερνοεπιθέσεων 6 επιπέδων, ML-DSA-65 FIPS 204, ForensicElenchos & B2B Energy Audit Certificates.
---

# ΛΟΓΟΣ Υβριδικό Όργανον (`agy-logos` v0.6.0) — Zero-Skip Λειτουργία & 18 Εργαλεία

Το plugin λειτουργεί με **18 εργαλεία MCP**, **Zero-Skip Lifecycle Hooks** (`PreInvocation` + `PreToolUse`), **Ακριβές Arch & HA Design Gate** (`logos_verify_ha_topology`) και **κοινή μνήμη σε `Claude CLI` / `Codex CLI`**:

1. **Τρεις Ανεξάρτητοι Διακόπτες ON/OFF (`logos_manage_switches` & `logos-switch`):**
   - `logos-switch hooks on|off`, `logos-switch cli on|off`, `logos-switch arch on|off`, `logos-switch all on|off`, `logos-switch status`.
2. **Επιστήμη vs Δόξα (`logos_query_episteme` & `logos_submit_claim`):**
   - Υποστήριξη `lang="el"|"en"` (*Verified Invariants* / *Staged Hypotheses* / *Regression Scars*).
   - `provenance_source="llm_freeform"` δρομολογείται αυτόματα σε `Doxa` (TTL) — μόνο `domain_template`, `rust_ast_vc`, `phusis_anchor` ή `owner_approved` σφραγίζονται σε `Episteme`.
3. **Κλειδωμένος Επαληθευτής HA & Direct Rust AST (`logos_verify_ha_topology`, `logos_verify_code_contract`):**
   - `logos_verify_ha_topology`: επαληθεύει quorum, split-brain fencing (`lease > hb + fence`), RTO/RPO με `Rat128` Simplex + `Farkas` dual.
   - `logos_verify_code_contract`: δέχεται απευθείας `rust_source` ή `rust_file_path` + `fn_name` και εξάγει αυτόματα pre/postconditions + checks overflow (`+`/`-`).
4. **Υβριδικοί Λύτες Zero-Trust (`logos_solve_sat_bv`, `logos_solve_simplex_lia`, `logos_check_dependent_proof`, `logos_verify_mldsa65`):**
   - Εξαγωγή `DIMACS`/`SMT-LIB2` (`export_format`) και προαιρετικός εξωτερικός λύτης (`external_solver_bin`) με υποχρεωτική επαλήθευση witness/`RUP`/`Farkas` σε pure Rust.
5. **Άμυνα AI, `bwrap` Kernel Sandbox & B2B Energy Audit (`logos_ai_cyber_defense`, `logos_forensic_cross_examine`, `logos_b2b_energy_audit`, `logos_peripeteia_bifurcation`, `logos_phusis_audit_trace`, `logos_anabasis_govern`):**
   - `mode="kernel_sandbox_plan"` παράγει προφίλ Linux `bwrap` (read-only TCB inodes).
   - `logos_b2b_energy_audit` παράγει B2B ενεργειακό & θερμικό έλεγχο με `PassiveRcThermalDecay`, `CrossZoneEquilibriumDrift`, `Optimal Probe` και υπογραφή `ML-DSA-65`.
6. **Διαδραστικό Side Panel (`logos_open_organon`):** Άνοιγμα του `[ΛΟΓΟΣ Hybrid Organon](customization://agy-logos)` με δίγλωσση εναλλαγή `EL / EN`.
7. **Τελική Αναφορά Συνεισφοράς (`### 🏛️ Αναφορά Συνεισφοράς ΛΟΓΟΣ`):** Υποχρεωτική αναφορά στο τέλος κάθε εργασίας/απάντησης strictly με παρατηρημένα στοιχεία (`0` επινοημένες κλήσεις· ό,τι δεν παρατηρήθηκε -> «μη διαθέσιμο»).
