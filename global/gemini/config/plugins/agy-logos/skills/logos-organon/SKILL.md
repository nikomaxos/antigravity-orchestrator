---
name: logos-organon
description: >-
  Ενεργός ντετερμινιστικός κριτής, Φύλακας AI Κυβερνοεπιθέσεων 6 επιπέδων, αυτόνομος λύτης αποδείξεων (CDCL+RUP SAT, Exact Rat128 Simplex+Farkas/LIA, EUF/QF_BV,
  Dependent Type Kernel, Code VC Extractor, ML-DSA-65 FIPS 204, ForensicElenchos) και μόνιμη μνήμη μάθησης ανά workspace (`Episteme` + `Obelos` Scar-Tissue + μόνιμο `Anabasis`).
---

# ΛΟΓΟΣ Υβριδικό Όργανον (`agy-logos` v0.5.0) — Πρωτόκολλο Καθημερινής Εκπαίδευσης & Ασφάλειας

Για να εκπαιδεύεται και να προστατεύει ενεργά ο ΛΟΓΟΣ κατά την καθημερινή εργασία σε κάθε project/workspace (`/home/nick/Development/...`), ακολούθησε το εξής workflow (`15` εργαλεία MCP):

1. **Αρχή Εργασίας (`logos_query_episteme`):**
   - Κάλεσε `logos_query_episteme` με το `workspace_key` και περιγραφή της τρέχουσας αλλαγής.
   - Έλεγξε `episteme`, `scar_warnings` (ουλές Obelos), και βαθμονομημένες εκτιμήσεις καυσίμου (`model_calibrations`).
2. **Πριν από Κρίσιμες Αλλαγές Λογικής / Ασφάλειας / Ορίων (`logos_verify_code_contract` / `logos_solve_sat_bv` / `logos_solve_simplex_lia` / `logos_verify_mldsa65`):**
   - Έλεγξε αριθμητικά όρια (`no_add_overflow_u`, off-by-one, budgets, quotas) με τα εργαλεία επαλήθευσης ή επαλήθευσε μετακβαντικές υπογραφές `ML-DSA-65` (FIPS 204). Αν βγει `VERIFIED_SOUND`, πέρασε `seal_episteme: true` για PQC `Sphragis` σφράγιση.
3. **Άμυνα από AI Κυβερνοεπιθέσεις & Δικανικός Έλεγχος (`logos_ai_cyber_defense` / `logos_forensic_cross_examine`):**
   - Σάρωσε μη αξιόπιστα payloads, URIs (`SSRF` CIDR), paths (`..`), honey-tokens (`logos_kodon_...`), ή πολυβηματικές αλυσίδες split-horizon με `logos_ai_cyber_defense`.
   - Αν υπάρχουν αντιφατικές μαρτυρίες, προδιαγραφές ή traces, τρέξε `logos_forensic_cross_examine` για ανάλυση Zeno/circular-citation/Farkas MUS, ισοδύναμες υποθέσεις και τη **βέλτιστη ερώτηση αποσαφήνισης**.
4. **Εποπτεία Deep Reasoning (`logos_anabasis_govern` & `logos_submit_claim` / `logos_retract_obelos`):**
   - Η κατάσταση Anabasis αποθηκεύεται μόνιμα στο δίσκο (`anabasis_store.json`) με HMAC + monotonic fence ώστε να μην επανεκκινείται το καύσιμο ή το `RefusalTerminalLock`.
   - Με την ολοκλήρωση κάθε session επίλυσης, κάλεσε `logos_anabasis_govern(action: "close")` για ενημέρωση Stern-Brocot ανά model tier.
5. **Διαδραστικό Side Panel (`logos_open_organon`):**
   - Εμφάνισε το UI `[ΛΟΓΟΣ Hybrid Organon](customization://agy-logos)` όποτε ο χρήστης θέλει να επιθεωρήσει το Episteme DAG, να τρέξει εξομοίωση *Περιπέτειας*, ή να καλέσει αυτόνομους λύτες.
