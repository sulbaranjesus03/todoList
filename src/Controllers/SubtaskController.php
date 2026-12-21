<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Http;
use App\Core\Session;
use App\Models\Subtask;

final class SubtaskController
{
    private const MAX_TITLE_LENGTH = 255;

    public function __construct(private Subtask $subtasks = new Subtask()) {}

    /** POST /api/tasks/{taskId}/subtasks */
    public function store(int $taskId): void
    {
        $title = Http::body()['title'] ?? '';
        $title = is_string($title) ? trim($title) : '';
        if ($title === '') { Http::json(['error' => 'El campo "title" es obligatorio.'], 400); return; }
        if (mb_strlen($title) > self::MAX_TITLE_LENGTH) {
            Http::json(['error' => 'El título no puede superar ' . self::MAX_TITLE_LENGTH . ' caracteres.'], 400); return;
        }
        $subtask = $this->subtasks->create($taskId, $this->uid(), $title);
        $subtask === null
            ? Http::json(['error' => 'Tarea no encontrada.'], 404)
            : Http::json(['data' => $subtask], 201);
    }

    /** PATCH /api/tasks/{taskId}/subtasks/{id}/toggle */
    public function toggle(int $taskId, int $id): void
    {
        $subtask = $this->subtasks->toggle($id, $taskId, $this->uid());
        $subtask === null
            ? Http::json(['error' => 'Subtarea no encontrada.'], 404)
            : Http::json(['data' => $subtask]);
    }

    /** DELETE /api/tasks/{taskId}/subtasks/{id} */
    public function destroy(int $taskId, int $id): void
    {
        $this->subtasks->delete($id, $taskId, $this->uid())
            ? Http::json(['message' => 'Subtarea eliminada.'])
            : Http::json(['error' => 'Subtarea no encontrada.'], 404);
    }

    private function uid(): int { return (int) Session::userId(); }
}
