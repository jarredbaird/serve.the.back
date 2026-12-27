/* Password reset links (CU-1k5vxj9fudk).
 *
 * Only a SHA-256 hash of each token is stored, so reading this table is not
 * enough to reset anyone's password. */

exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE password_resets (
      pr_id      SERIAL PRIMARY KEY,
      u_id       INTEGER NOT NULL REFERENCES users (u_id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      expires_at TIMESTAMPTZ NOT NULL,
      used_at    TIMESTAMPTZ
    );
    CREATE INDEX password_resets_u_id_idx ON password_resets (u_id, created_at);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP TABLE IF EXISTS password_resets;`);
};
