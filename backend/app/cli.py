"""CLI administrative helpers for Lienor (run strictly inside the Debian backend container)."""

import argparse
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password, validate_password_policy
from app.models.foundation import FamilyMember
from app.services.audit import record_audit_event
from app.services.synapse_admin import (
    SynapseAdminClient,
    SynapseProvisionError,
    format_matrix_user_id,
)


async def bootstrap_owner(username: str, first_name: str, last_name: str) -> int:
    username = username.strip().lower()
    password = getpass.getpass("Mot de passe du propriétaire (min 12 caractères) : ")
    confirm = getpass.getpass("Confirmez le mot de passe : ")
    if password != confirm:
        print("Erreur: les mots de passe ne correspondent pas.", file=sys.stderr)
        return 1
    policy_error = validate_password_policy(password)
    if policy_error:
        print(f"Erreur: {policy_error}", file=sys.stderr)
        return 1

    async with AsyncSessionLocal() as db:
        existing_owner = await db.execute(
            select(FamilyMember).where(FamilyMember.role == "owner")
        )
        if existing_owner.scalar_one_or_none():
            print("Erreur: un compte propriétaire existe déjà.", file=sys.stderr)
            return 1

        existing_user = await db.execute(
            select(FamilyMember).where(FamilyMember.username == username)
        )
        if existing_user.scalar_one_or_none():
            print("Erreur: cet identifiant existe déjà.", file=sys.stderr)
            return 1

        display_name = f"{first_name.strip()} {last_name.strip()}".strip()
        matrix_user_id: str | None = None
        matrix_status = "pending"
        matrix_error: str | None = None

        synapse = SynapseAdminClient()
        try:
            candidate_mxid = format_matrix_user_id(username)
            await synapse.provision_user(
                matrix_user_id=candidate_mxid,
                display_name=display_name,
                password=password,
                is_admin=False,
            )
            matrix_user_id = candidate_mxid
            matrix_status = "provisioned"
        except SynapseProvisionError as exc:
            matrix_status = "failed"
            matrix_error = exc.code
            print(f"[attention] Provisionnement Matrix différé: {exc.message}", file=sys.stderr)

        member = FamilyMember(
            username=username,
            password_hash=hash_password(password),
            first_name=first_name.strip(),
            last_name=last_name.strip(),
            display_name=display_name,
            role="owner",
            status="active",
            matrix_user_id=matrix_user_id,
            matrix_provision_status=matrix_status,
            matrix_provision_error=matrix_error,
        )
        db.add(member)
        await db.flush()
        await record_audit_event(
            db,
            event_type="OWNER_BOOTSTRAPPED",
            target_member_id=member.id,
            metadata={"username": username, "matrix_status": matrix_status},
        )
        await db.commit()
        print(f"[ok] Propriétaire '{username}' créé (Matrix: {matrix_status}).")
        return 0


def main() -> None:
    parser = argparse.ArgumentParser(description="Outils CLI Lienor")
    sub = parser.add_subparsers(dest="command", required=True)
    bp = sub.add_parser("bootstrap-owner", help="Créer le premier compte propriétaire")
    bp.add_argument("--username", required=True)
    bp.add_argument("--first-name", required=True)
    bp.add_argument("--last-name", required=True)
    args = parser.parse_args()

    if args.command == "bootstrap-owner":
        raise SystemExit(asyncio.run(bootstrap_owner(args.username, args.first_name, args.last_name)))


if __name__ == "__main__":
    main()
