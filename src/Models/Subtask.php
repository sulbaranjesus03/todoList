<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Database;
use PDO;

final class Subtask
{
    private PDO $db;

    public function __construct(?PDO $db = null)
    {
        $this->db = $db ?? Database::getConnection();
    }

    public function allByTaskIds(array $taskIds, int $userId): array
    {
        if ($taskIds === []) return [];
        $placeholders = implode(',', array_fill(0, count($taskIds), '?'));
        $stmt = $this->db->prepare(
            "SELECT s.id, s.task_id, s.title, s.completed, s.position
             FROM subtasks s
             JOIN tasks t ON t.id = s.task_id
             WHERE t.user_id = ? AND s.task_id IN ($placeholders)
             ORDER BY s.completed ASC, s.position ASC, s.id ASC"
        );
        $stmt->execute(array_merge([$userId], array_values($taskIds)));
        $out = [];
        foreach ($stmt->fetchAll() as $row) {
            $tid = (int) $row['task_id'];
            $out[$tid][] = $this->cast($row);
        }
        return $out;
    }

    public function find(int $id, int $taskId, int $userId): ?array
    {
        $stmt = $this->db->prepare(
            'SELECT s.id, s.task_id, s.title, s.completed, s.position
             FROM subtasks s JOIN tasks t ON t.id = s.task_id
             WHERE s.id = :id AND s.task_id = :tid AND t.user_id = :uid'
        );
        $stmt->execute([':id' => $id, ':tid' => $taskId, ':uid' => $userId]);
        $row = $stmt->fetch();
        return $row ? $this->cast($row) : null;
    }

    public function create(int $taskId, int $userId, string $title): ?array
    {
        if (!$this->taskOwned($taskId, $userId)) return null;
        $pos = $this->db->prepare('SELECT COALESCE(MAX(position), 0) + 1 FROM subtasks WHERE task_id = :tid');
        $pos->execute([':tid' => $taskId]);
        $stmt = $this->db->prepare(
            'INSERT INTO subtasks (task_id, title, position) VALUES (:tid, :title, :pos)'
        );
        $stmt->execute([':tid' => $taskId, ':title' => $title, ':pos' => (int) $pos->fetchColumn()]);
        return $this->find((int) $this->db->lastInsertId(), $taskId, $userId);
    }

    public function toggle(int $id, int $taskId, int $userId): ?array
    {
        $stmt = $this->db->prepare(
            'UPDATE subtasks SET completed = 1 - completed
             WHERE id = :id AND task_id = :tid
             AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = :tid2 AND t.user_id = :uid)'
        );
        $stmt->execute([':id' => $id, ':tid' => $taskId, ':tid2' => $taskId, ':uid' => $userId]);
        return $stmt->rowCount() > 0 ? $this->find($id, $taskId, $userId) : null;
    }

    public function delete(int $id, int $taskId, int $userId): bool
    {
        $stmt = $this->db->prepare(
            'DELETE FROM subtasks
             WHERE id = :id AND task_id = :tid
             AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = :tid2 AND t.user_id = :uid)'
        );
        $stmt->execute([':id' => $id, ':tid' => $taskId, ':tid2' => $taskId, ':uid' => $userId]);
        return $stmt->rowCount() > 0;
    }

    private function taskOwned(int $taskId, int $userId): bool
    {
        $stmt = $this->db->prepare('SELECT 1 FROM tasks WHERE id = :id AND user_id = :uid');
        $stmt->execute([':id' => $taskId, ':uid' => $userId]);
        return (bool) $stmt->fetchColumn();
    }

    private function cast(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'task_id' => (int) $row['task_id'],
            'title' => (string) $row['title'],
            'completed' => (bool) $row['completed'],
            'position' => (int) $row['position'],
        ];
    }
}
