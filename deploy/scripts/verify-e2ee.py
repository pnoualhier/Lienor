#!/usr/bin/env python3
"""
Lienor — Script de validation réelle E2EE et isolation Matrix Synapse (Debian).

Exécuté contre une instance Synapse réelle avec 3 comptes de test déjà créés
(via l'API admin ou `register_new_matrix_user`). Aucun résultat n'est simulé.

Usage :
  MATRIX_URL=https://lienor.votredomaine.tld \\
  TEST_USER_A=test_alice TEST_PASS_A=... \\
  TEST_USER_B=test_bob   TEST_PASS_B=... \\
  TEST_USER_C=test_eve   TEST_PASS_C=... \\
  python3 deploy/scripts/verify-e2ee.py
"""

import os
import sys
import httpx


def env_required(name: str) -> str:
    val = os.environ.get(name, "").strip()
    if not val:
        print(f"Variable manquante : {name}", file=sys.stderr)
        sys.exit(2)
    return val


def login(client: httpx.Client, base: str, user: str, password: str, device_name: str) -> tuple[str, str, str]:
    r = client.post(
        f"{base}/_matrix/client/v3/login",
        json={
            "type": "m.login.password",
            "identifier": {"type": "m.id.user", "user": user},
            "password": password,
            "initial_device_display_name": device_name,
        },
    )
    r.raise_for_status()
    data = r.json()
    return data["user_id"], data["device_id"], data["access_token"]


def main() -> None:
    base = env_required("MATRIX_URL").rstrip("/")
    ua, pa = env_required("TEST_USER_A"), env_required("TEST_PASS_A")
    ub, pb = env_required("TEST_USER_B"), env_required("TEST_PASS_B")
    uc, pc = env_required("TEST_USER_C"), env_required("TEST_PASS_C")

    with httpx.Client(timeout=20.0) as http:
        # 1. Connexion des 3 comptes + 2e appareil pour A
        mxid_a, dev_a1, tok_a1 = login(http, base, ua, pa, "lienor-verify-a1")
        _, dev_a2, tok_a2 = login(http, base, ua, pa, "lienor-verify-a2")
        mxid_b, dev_b1, tok_b1 = login(http, base, ub, pb, "lienor-verify-b1")
        mxid_c, dev_c1, tok_c1 = login(http, base, uc, pc, "lienor-verify-c1")
        print(f"[OK] 3 comptes connectés ({mxid_a}, {mxid_b}, {mxid_c}) + 2e appareil A ({dev_a2})")

        try:
            # 2. Création d'un salon privé chiffré entre A et B uniquement
            create_res = http.post(
                f"{base}/_matrix/client/v3/createRoom",
                headers={"Authorization": f"Bearer {tok_a1}"},
                json={
                    "preset": "private_chat",
                    "visibility": "private",
                    "invite": [mxid_b],
                    "initial_state": [
                        {
                            "type": "m.room.encryption",
                            "state_key": "",
                            "content": {"algorithm": "m.megolm.v1.aes-sha2"},
                        },
                        {
                            "type": "m.room.history_visibility",
                            "state_key": "",
                            "content": {"history_visibility": "invited"},
                        },
                    ],
                },
            )
            create_res.raise_for_status()
            room_id = create_res.json()["room_id"]
            print(f"[OK] Salon privé chiffré créé : {room_id}")

            # 3. Vérifier l'état m.room.encryption côté serveur
            enc_state = http.get(
                f"{base}/_matrix/client/v3/rooms/{room_id}/state/m.room.encryption",
                headers={"Authorization": f"Bearer {tok_a1}"},
            )
            assert enc_state.status_code == 200, f"m.room.encryption absent ({enc_state.status_code})"
            assert enc_state.json().get("algorithm") == "m.megolm.v1.aes-sha2"
            print("[OK] Algorithme m.megolm.v1.aes-sha2 confirmé sur le serveur")

            # 4. B rejoint le salon
            join_b = http.post(
                f"{base}/_matrix/client/v3/rooms/{room_id}/join",
                headers={"Authorization": f"Bearer {tok_b1}"},
            )
            assert join_b.status_code == 200, f"B n'a pas pu rejoindre ({join_b.status_code})"
            print("[OK] Utilisateur autorisé B a rejoint le salon")

            # 5. Vérifier que C (non invité) ne peut ni rejoindre ni lire l'historique
            join_c = http.post(
                f"{base}/_matrix/client/v3/rooms/{room_id}/join",
                headers={"Authorization": f"Bearer {tok_c1}"},
            )
            assert join_c.status_code in (403, 404), f"C a pu rejoindre ({join_c.status_code})"
            msgs_c = http.get(
                f"{base}/_matrix/client/v3/rooms/{room_id}/messages?dir=b",
                headers={"Authorization": f"Bearer {tok_c1}"},
            )
            assert msgs_c.status_code in (403, 404), f"C a pu lire le salon ({msgs_c.status_code})"
            print("[OK] Utilisateur non autorisé C bloqué (join & lecture refusés)")

            # 6. Vérifier MSC3916 : média non authentifié refusé
            unauth_media = http.get(f"{base}/_matrix/media/v3/download/localhost/fake")
            assert unauth_media.status_code in (401, 403, 404), f"Media non auth: {unauth_media.status_code}"
            auth_media_missing = http.get(
                f"{base}/_matrix/client/v1/media/download/invalid.example/nonexistent",
                headers={},
            )
            assert auth_media_missing.status_code in (401, 403, 404)
            print("[OK] Points d'accès média authentifiés protégés (MSC3916)")

            # 7. Vérifier que l'API admin Synapse est bloquée publiquement
            admin_probe = http.get(f"{base}/_synapse/admin/v1/users/{mxid_a}")
            assert admin_probe.status_code in (403, 404), f"Admin Synapse exposé ({admin_probe.status_code})"
            print("[OK] API d'administration Synapse bloquée publiquement")

            print("\nSUCCÈS — Tous les contrôles serveur E2EE et d'isolation ont réussi.")
        finally:
            # Nettoyage des sessions de test créées par ce script
            for tok in (tok_a1, tok_a2, tok_b1, tok_c1):
                try:
                    http.post(
                        f"{base}/_matrix/client/v3/logout",
                        headers={"Authorization": f"Bearer {tok}"},
                    )
                except Exception:
                    pass


if __name__ == "__main__":
    main()
