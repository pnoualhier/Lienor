"""Auth, sessions, MFA, profiles, guest role, and extensible permissions

Revision ID: 0002_auth_family_space
Revises: 0001_initial_schema
Create Date: 2026-12-31 08:00:00.000000
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0002_auth_family_space"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Extend family_members
    op.drop_constraint("ck_family_members_role", "family_members", type_="check")
    op.create_check_constraint(
        "ck_family_members_role",
        "family_members",
        "role IN ('owner', 'admin', 'member', 'guest')",
    )
    op.alter_column("family_members", "matrix_user_id", existing_type=sa.String(255), nullable=True)

    op.add_column("family_members", sa.Column("username", sa.String(64), nullable=False, server_default=""))
    op.add_column("family_members", sa.Column("password_hash", sa.Text(), nullable=False, server_default=""))
    op.add_column(
        "family_members",
        sa.Column("matrix_provision_status", sa.String(20), nullable=False, server_default="pending"),
    )
    op.add_column("family_members", sa.Column("matrix_provision_error", sa.String(120), nullable=True))
    op.add_column("family_members", sa.Column("first_name", sa.String(80), nullable=False, server_default=""))
    op.add_column("family_members", sa.Column("last_name", sa.String(80), nullable=False, server_default=""))
    op.add_column("family_members", sa.Column("avatar_filename", sa.String(120), nullable=True))
    op.add_column("family_members", sa.Column("bio", sa.String(500), nullable=True))
    op.add_column("family_members", sa.Column("birth_date", sa.Date(), nullable=True))
    op.add_column(
        "family_members",
        sa.Column(
            "privacy_preferences",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(
                '\'{"show_birth_date": true, "show_bio": true, "visible_to_guests": false}\'::jsonb'
            ),
        ),
    )
    op.add_column("family_members", sa.Column("mfa_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("family_members", sa.Column("mfa_secret_encrypted", sa.Text(), nullable=True))
    op.add_column(
        "family_members",
        sa.Column(
            "mfa_recovery_hashes",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.add_column(
        "family_members",
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("family_members", sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))

    op.execute(
        "UPDATE family_members SET username = split_part(ltrim(matrix_user_id, '@'), ':', 1) "
        "WHERE username = '' AND matrix_user_id IS NOT NULL"
    )
    op.alter_column("family_members", "username", server_default=None)
    op.alter_column("family_members", "password_hash", server_default=None)
    op.create_unique_constraint("uq_family_members_username", "family_members", ["username"])
    op.create_check_constraint(
        "ck_family_members_matrix_status",
        "family_members",
        "matrix_provision_status IN ('pending', 'provisioned', 'failed', 'disabled')",
    )

    # Extend invitations to support guest role
    op.drop_constraint("ck_invitations_role", "invitations", type_="check")
    op.create_check_constraint(
        "ck_invitations_role",
        "invitations",
        "intended_role IN ('admin', 'member', 'guest')",
    )

    # Sessions
    op.create_table(
        "user_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "member_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("family_members.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("session_type", sa.String(20), nullable=False, server_default="full"),
        sa.Column("device_name", sa.String(120), nullable=False, server_default="Navigateur"),
        sa.Column("user_agent_summary", sa.String(160), nullable=True),
        sa.Column("matrix_device_id", sa.String(120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoke_reason", sa.String(64), nullable=True),
        sa.CheckConstraint("session_type IN ('full', 'mfa_challenge')", name="ck_user_sessions_type"),
    )
    op.create_index(
        "ix_user_sessions_member_active",
        "user_sessions",
        ["member_id", "revoked_at", "expires_at"],
    )

    # Password reset tokens
    op.create_table(
        "password_reset_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "member_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("family_members.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("family_members.id"),
            nullable=True,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index(
        "ix_password_reset_member",
        "password_reset_tokens",
        ["member_id", "used_at", "expires_at"],
    )

    # Login attempts (rate limiting)
    op.create_table(
        "login_attempts",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("identifier", sa.String(64), nullable=False),
        sa.Column("client_key", sa.String(64), nullable=False),
        sa.Column("succeeded", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_login_attempts_identifier_time", "login_attempts", ["identifier", "created_at"])
    op.create_index("ix_login_attempts_client_time", "login_attempts", ["client_key", "created_at"])

    # Extensible module permissions overrides
    op.create_table(
        "module_permissions",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True, nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("module", sa.String(40), nullable=False),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("allowed", sa.Boolean(), nullable=False),
        sa.Column(
            "updated_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("family_members.id"),
            nullable=True,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("role", "module", "action", name="uq_module_permissions_role_mod_act"),
        sa.CheckConstraint(
            "role IN ('owner', 'admin', 'member', 'guest')",
            name="ck_module_permissions_role",
        ),
    )


def downgrade() -> None:
    op.drop_table("module_permissions")
    op.drop_index("ix_login_attempts_client_time", table_name="login_attempts")
    op.drop_index("ix_login_attempts_identifier_time", table_name="login_attempts")
    op.drop_table("login_attempts")
    op.drop_index("ix_password_reset_member", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")
    op.drop_index("ix_user_sessions_member_active", table_name="user_sessions")
    op.drop_table("user_sessions")

    op.drop_constraint("ck_invitations_role", "invitations", type_="check")
    op.create_check_constraint(
        "ck_invitations_role",
        "invitations",
        "intended_role IN ('admin', 'member')",
    )

    op.drop_constraint("ck_family_members_matrix_status", "family_members", type_="check")
    op.drop_constraint("uq_family_members_username", "family_members", type_="unique")
    for col in (
        "locked_until",
        "failed_login_attempts",
        "mfa_recovery_hashes",
        "mfa_secret_encrypted",
        "mfa_enabled",
        "privacy_preferences",
        "birth_date",
        "bio",
        "avatar_filename",
        "last_name",
        "first_name",
        "matrix_provision_error",
        "matrix_provision_status",
        "password_hash",
        "username",
    ):
        op.drop_column("family_members", col)
    op.alter_column("family_members", "matrix_user_id", existing_type=sa.String(255), nullable=False)
    op.drop_constraint("ck_family_members_role", "family_members", type_="check")
    op.create_check_constraint(
        "ck_family_members_role",
        "family_members",
        "role IN ('owner', 'admin', 'member')",
    )
