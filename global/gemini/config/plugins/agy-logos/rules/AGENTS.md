# ΛΟΓΟΣ Hybrid Organon (`agy-logos` v0.5.0) — Καθημερινή Λειτουργία & Εκπαίδευση

Όταν το plugin `agy-logos` είναι ενεργό σε έναν σταθμό εργασίας Linux/Omarchy, το **ΛΟΓΟΣ Organon MCP** εκτελείται τοπικά (static `x86_64-unknown-linux-musl`, `0` εξαρτήσεις, `15` εργαλεία):

1. **Ανάκληση Μνήμης Workspace (`logos_query_episteme`):** Στην αρχή κάθε μη-τετριμμένου coding/architecture task, έλεγχε τοπικά τους σφραγισμένους κανόνες `Episteme`, τις προειδοποιήσεις ουλών `Obelos` (`scar_warnings`) και τις βαθμονομήσεις `Anabasis`.
2. **Αυτόνομη Επαλήθευση (`logos_verify_code_contract` / `logos_solve_sat_bv` / `logos_solve_simplex_lia` / `logos_verify_mldsa65`):** Επαλήθευε όρια ακεραίων/overflow, γραμμικά συστήματα ρητών και μετακβαντικές υπογραφές `ML-DSA-65`. Αν η σύμβαση αποδειχθεί `VERIFIED_SOUND`, σφράγισέ τη (`seal_episteme: true`) με PQC `Sphragis` στη μόνιμη μνήμη workspace (`organon_store.json`).
3. **Άμυνα AI Κυβερνοεπιθέσεων & Δικανικός Έλεγχος (`logos_ai_cyber_defense` / `logos_forensic_cross_examine`):** Φιλτράριζε μη αξιόπιστα payloads, URIs (`SSRF` CIDR), διαδρομές (`..`), honey-tokens (`logos_kodon_...`) και αντιφατικές προδιαγραφές/μαρτυρίες (*Zeno*, *Farkas MUS*, βέλτιστη ερώτηση αποσαφήνισης).
4. **Ανάκληση & Καύσιμο (`logos_retract_obelos` / `logos_anabasis_govern`):** Αν απορριφθεί/ακυρωθεί υπόθεση, κάλεσε `logos_retract_obelos` για καταγραφή ουλής στο workspace· η κατάσταση καυσίμου `Anabasis` διατηρείται μόνιμα στο `anabasis_store.json`.
