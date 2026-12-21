<?php
declare(strict_types=1);

namespace App\Models;

use App\Core\Database;
use PDO;

final class Task
{
    private PDO $db;

    public function __construct(?PDO $db = null)
    {
        $this->db = $db ?? Database::getConnection();
    }

    public function all(int $userId): array
    {
        $stmt = $this->db->prepare(
            'SELECT id, title, content, completed, created_at FROM tasks WHERE user_id = :uid ORDER BY id DESC'
        );
        $stmt->execute([':uid' => $userId]);
        $tasks = array_map([$this, 'cast'], $stmt->fetchAll());
        if ($tasks === []) return $tasks;

        $ids = array_column($tasks, 'id');
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $q = $this->db->prepare(
            "SELECT s.id, s.task_id, s.title, s.completed, s.position
             FROM subtasks s JOIN tasks t ON t.id = s.task_id
             WHERE t.user_id = ? AND s.task_id IN ($placeholders)
             ORDER BY s.completed ASC, s.position ASC, s.id ASC"
        );
        $q->execute(array_merge([$userId], $ids));
        $byTask = [];
        foreach ($q->fetchAll() as $row) {
            $tid = (int) $row['task_id'];
            $byTask[$tid][] = [
                'id' => (int) $row['id'],
                'task_id' => $tid,
                'title' => (string) $row['title'],
                'completed' => (bool) $row['completed'],
                'position' => (int) $row['position'],
            ];
        }
        foreach ($tasks as &$task) {
            $task['subtasks'] = $byTask[$task['id']] ?? [];
        }
        return $tasks;
    }

    public function find(int $id, int $userId): ?array
    {
        $stmt = $this->db->prepare(
            'SELECT id, title, content, completed, created_at FROM tasks WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([':id' => $id, ':uid' => $userId]);
        $row = $stmt->fetch();
        if (!$row) return null;
        $task = $this->cast($row);
        $q = $this->db->prepare(
            'SELECT id, task_id, title, completed, position FROM subtasks WHERE task_id = :tid ORDER BY completed ASC, position ASC, id ASC'
        );
        $q->execute([':tid' => $id]);
        $task['subtasks'] = array_map(static fn($r) => [
            'id' => (int) $r['id'],
            'task_id' => (int) $r['task_id'],
            'title' => (string) $r['title'],
            'completed' => (bool) $r['completed'],
            'position' => (int) $r['position'],
        ], $q->fetchAll());
        return $task;
    }

    public function create(int $userId, string $title, string $content = ''): array
    {
        $stmt = $this->db->prepare(
            'INSERT INTO tasks (title, content, user_id) VALUES (:title, :content, :uid)'
        );
        $stmt->execute([':title' => $title, ':content' => $content, ':uid' => $userId]);

        return $this->find((int) $this->db->lastInsertId(), $userId);
    }

    public function update(int $id, int $userId, string $title, string $content = ''): ?array
    {
        $stmt = $this->db->prepare(
            'UPDATE tasks SET title = :title, content = :content WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([
            ':id' => $id,
            ':uid' => $userId,
            ':title' => $title,
            ':content' => $content,
        ]);

        return $this->find($id, $userId);
    }

    public function toggle(int $id, int $userId): ?array
    {
        $stmt = $this->db->prepare(
            'UPDATE tasks SET completed = 1 - completed WHERE id = :id AND user_id = :uid'
        );
        $stmt->execute([':id' => $id, ':uid' => $userId]);

        return $stmt->rowCount() > 0 ? $this->find($id, $userId) : null;
    }

    public function delete(int $id, int $userId): bool
    {
        $stmt = $this->db->prepare('DELETE FROM tasks WHERE id = :id AND user_id = :uid');
        $stmt->execute([':id' => $id, ':uid' => $userId]);

        return $stmt->rowCount() > 0;
    }

    private function cast(array $row): array
    {
        $row['id']        = (int) $row['id'];
        $row['content']   = (string) ($row['content'] ?? '');
        $row['completed'] = (bool) $row['completed'];

        return $row;
    }
}