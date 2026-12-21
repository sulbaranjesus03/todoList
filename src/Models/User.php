<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Database;
use PDO;

final class User
{
    private PDO $db;

    public function __construct(?PDO $db = null)
    {
        $this->db = $db ?? Database::getConnection();
    }

    /** Lanza PDOException (código 23000) si el email ya existe. */
    public function create(string $name, string $email, string $password): array
    {
        $stmt = $this->db->prepare(
            'INSERT INTO users (name, email, password_hash) VALUES (:name, :email, :hash)'
        );
        $stmt->execute([
            ':name'  => $name,
            ':email' => $email,
            ':hash'  => password_hash($password, PASSWORD_DEFAULT),
        ]);

        return $this->findById((int) $this->db->lastInsertId());
    }

    /** Incluye password_hash: solo para uso interno del login. */
    public function findByEmail(string $email): ?array
    {
        $stmt = $this->db->prepare('SELECT * FROM users WHERE email = :email');
        $stmt->execute([':email' => $email]);

        return $stmt->fetch() ?: null;
    }

    public function findById(int $id): ?array
    {
        $stmt = $this->db->prepare('SELECT id, name, email FROM users WHERE id = :id');
        $stmt->execute([':id' => $id]);
        $row = $stmt->fetch();

        return $row ? ['id' => (int) $row['id'], 'name' => $row['name'], 'email' => $row['email']] : null;
    }

    /** Incluye password_hash: solo para verificación interna. */
    public function findAuthById(int $id): ?array
    {
        $stmt = $this->db->prepare('SELECT id, name, email, password_hash FROM users WHERE id = :id');
        $stmt->execute([':id' => $id]);
        return $stmt->fetch() ?: null;
    }

    /** Lanza PDOException (23000) si el email ya existe. */
    public function updateProfile(int $id, string $name, string $email): ?array
    {
        $stmt = $this->db->prepare('UPDATE users SET name = :name, email = :email WHERE id = :id');
        $stmt->execute([':name' => $name, ':email' => $email, ':id' => $id]);
        return $this->findById($id);
    }

    public function updatePassword(int $id, string $password): void
    {
        $stmt = $this->db->prepare('UPDATE users SET password_hash = :hash WHERE id = :id');
        $stmt->execute([':hash' => password_hash($password, PASSWORD_DEFAULT), ':id' => $id]);
    }

    public function createPasswordReset(int $userId, string $tokenHash, string $expiresAt): void
    {
        $stmt = $this->db->prepare('DELETE FROM password_resets WHERE user_id = :uid OR expires_at <= CURRENT_TIMESTAMP OR used_at IS NOT NULL');
        $stmt->execute([':uid' => $userId]);
        $stmt = $this->db->prepare('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (:uid, :hash, :exp)');
        $stmt->execute([':uid' => $userId, ':hash' => $tokenHash, ':exp' => $expiresAt]);
    }

    public function findValidPasswordReset(string $tokenHash): ?array
    {
        $stmt = $this->db->prepare(
            'SELECT pr.id, pr.user_id, u.email, u.name
             FROM password_resets pr
             JOIN users u ON u.id = pr.user_id
             WHERE pr.token_hash = :hash AND pr.used_at IS NULL AND pr.expires_at > CURRENT_TIMESTAMP
             LIMIT 1'
        );
        $stmt->execute([':hash' => $tokenHash]);
        return $stmt->fetch() ?: null;
    }

    public function consumePasswordReset(int $resetId, int $userId): void
    {
        $stmt = $this->db->prepare('UPDATE password_resets SET used_at = CURRENT_TIMESTAMP WHERE id = :id');
        $stmt->execute([':id' => $resetId]);
        $stmt = $this->db->prepare('DELETE FROM password_resets WHERE user_id = :uid');
        $stmt->execute([':uid' => $userId]);
    }
}