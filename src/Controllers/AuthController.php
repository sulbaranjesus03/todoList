<?php
declare(strict_types=1);

namespace App\Controllers;

use App\Core\Http;
use App\Core\Session;
use App\Models\User;

final class AuthController
{
    public function __construct(private User $users = new User())
    {
    }

    /** POST /api/auth/register */
    public function register(): void
    {
        $b        = Http::body();
        $name     = trim((string) ($b['name'] ?? ''));
        $email    = strtolower(trim((string) ($b['email'] ?? '')));
        $password = (string) ($b['password'] ?? '');

        if (mb_strlen($name) < 2 || mb_strlen($name) > 50) {
            Http::json(['error' => 'El nombre debe tener entre 2 y 50 caracteres.'], 400);
            return;
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
            Http::json(['error' => 'El correo electrónico no es válido.'], 400);
            return;
        }
        if (strlen($password) < 8 || strlen($password) > 72) { // 72 = límite de bcrypt
            Http::json(['error' => 'La contraseña debe tener entre 8 y 72 caracteres.'], 400);
            return;
        }

        try {
            $user = $this->users->create($name, $email, $password);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') { // UNIQUE violada
                Http::json(['error' => 'Ya existe una cuenta con ese correo.'], 409);
                return;
            }
            throw $e;
        }

        Session::login($user['id']);
        Http::json(['data' => $user, 'csrf' => Session::csrf()], 201);
    }

    /** POST /api/auth/login */
    public function login(): void
    {
        $b        = Http::body();
        $email    = strtolower(trim((string) ($b['email'] ?? '')));
        $password = (string) ($b['password'] ?? '');

        $user = $email !== '' ? $this->users->findByEmail($email) : null;

        if ($user === null) {
            password_hash($password, PASSWORD_DEFAULT); // iguala tiempos de respuesta
        }

        // Mensaje genérico: no revela si el correo existe
        if ($user === null || !password_verify($password, $user['password_hash'])) {
            Http::json(['error' => 'Correo o contraseña incorrectos.'], 401);
            return;
        }

        Session::login((int) $user['id']);
        Http::json([
            'data' => ['id' => (int) $user['id'], 'name' => $user['name'], 'email' => $user['email']],
            'csrf' => Session::csrf(),
        ]);
    }

    /** POST /api/auth/logout */
    public function logout(): void
    {
        Session::logout();
        Http::json(['message' => 'Sesión cerrada.']);
    }

    /** GET /api/auth/me → 200 con data=null si no hay sesión (evita errores en consola) */
    public function me(): void
    {
        $id   = Session::userId();
        $user = $id ? $this->users->findById($id) : null;

        Http::json(['data' => $user, 'csrf' => Session::csrf()]);
    }

    /** PATCH /api/auth/profile */
    public function updateProfile(): void
    {
        $id = Session::userId();
        if ($id === null) { Http::json(['error' => 'No autenticado.'], 401); return; }

        $b     = Http::body();
        $name  = trim((string) ($b['name'] ?? ''));
        $email = strtolower(trim((string) ($b['email'] ?? '')));

        if (mb_strlen($name) < 2 || mb_strlen($name) > 50) {
            Http::json(['error' => 'El nombre debe tener entre 2 y 50 caracteres.'], 400);
            return;
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
            Http::json(['error' => 'El correo electrónico no es válido.'], 400);
            return;
        }

        try {
            $user = $this->users->updateProfile($id, $name, $email);
        } catch (\PDOException $e) {
            if ($e->getCode() === '23000') {
                Http::json(['error' => 'Ya existe una cuenta con ese correo.'], 409);
                return;
            }
            throw $e;
        }

        if ($user === null) { Http::json(['error' => 'Usuario no encontrado.'], 404); return; }
        Http::json(['data' => $user, 'csrf' => Session::csrf()]);
    }

    /** PATCH /api/auth/password */
    public function updatePassword(): void
    {
        $id = Session::userId();
        if ($id === null) { Http::json(['error' => 'No autenticado.'], 401); return; }

        $b       = Http::body();
        $current = (string) ($b['current_password'] ?? '');
        $next    = (string) ($b['new_password'] ?? '');

        if (strlen($next) < 8 || strlen($next) > 72) {
            Http::json(['error' => 'La contraseña nueva debe tener entre 8 y 72 caracteres.'], 400);
            return;
        }

        $user = $this->users->findAuthById($id);
        if ($user === null || !password_verify($current, $user['password_hash'])) {
            Http::json(['error' => 'La contraseña actual no es correcta.'], 401);
            return;
        }

        $this->users->updatePassword($id, $next);
        Session::login($id); // rota sesión al cambiar contraseña
        Http::json(['message' => 'Contraseña actualizada.', 'csrf' => Session::csrf()]);
    }

    /** POST /api/auth/forgot-password */
    public function forgotPassword(): void
    {
        $b = Http::body();
        $email = strtolower(trim((string) ($b['email'] ?? '')));
        $generic = ['message' => 'Si el correo existe, te enviamos un enlace para restablecer tu contraseña.'];

        if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
            Http::json($generic);
            return;
        }

        $user = $this->users->findByEmail($email);
        if ($user !== null) {
            $token = bin2hex(random_bytes(32));
            $hash = hash('sha256', $token);
            $expires = gmdate('Y-m-d H:i:s', time() + 3600);
            $this->users->createPasswordReset((int) $user['id'], $hash, $expires);
            $this->sendResetEmail($email, (string) ($user['name'] ?? ''), $token);
        } else {
            usleep(150000);
        }

        Http::json($generic);
    }

    /** POST /api/auth/reset-password */
    public function resetPassword(): void
    {
        $b = Http::body();
        $token = trim((string) ($b['token'] ?? ''));
        $password = (string) ($b['password'] ?? '');

        if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
            Http::json(['error' => 'El enlace de recuperación no es válido o expiró.'], 400);
            return;
        }
        if (strlen($password) < 8 || strlen($password) > 72) {
            Http::json(['error' => 'La contraseña debe tener entre 8 y 72 caracteres.'], 400);
            return;
        }

        $reset = $this->users->findValidPasswordReset(hash('sha256', $token));
        if ($reset === null) {
            Http::json(['error' => 'El enlace de recuperación no es válido o expiró.'], 400);
            return;
        }

        $uid = (int) $reset['user_id'];
        $this->users->updatePassword($uid, $password);
        $this->users->consumePasswordReset((int) $reset['id'], $uid);
        Http::json(['message' => 'Contraseña actualizada. Ya puedes iniciar sesión.']);
    }

    private function sendResetEmail(string $email, string $name, string $token): void
    {
        $host = preg_replace('/[^a-zA-Z0-9.\-:]/', '', (string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
        $scheme = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $link = $scheme . '://' . $host . '/?reset=' . rawurlencode($token);
        $safeName = trim(str_replace(["\r", "\n"], '', $name)) ?: 'Hola';
        $safeLink = htmlspecialchars($link, ENT_QUOTES, 'UTF-8');
        $safeUser = htmlspecialchars($safeName, ENT_QUOTES, 'UTF-8');
        $subject = 'Restablecimiento de contraseña | TaskFlow';
        $text = "Hola {$safeName},\n\n"
            . "Recibimos una solicitud para restablecer la contraseña de tu cuenta en TaskFlow.\n\n"
            . "Para continuar, abre el siguiente enlace (válido por 1 hora):\n{$link}\n\n"
            . "Si no solicitaste este cambio, puedes ignorar este mensaje. Tu contraseña actual seguirá siendo válida.\n\n"
            . "TaskFlow\nEste es un mensaje automático, por favor no respondas.";
        $html = '<div style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">'
            . '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">'
            . '<div style="padding:24px;background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#ffffff;">'
            . '<p style="margin:0;font-size:22px;font-weight:700;line-height:1.2;">TaskFlow</p>'
            . '<p style="margin:8px 0 0;font-size:13px;opacity:.92;">Seguridad de la cuenta</p>'
            . '</div>'
            . '<div style="padding:28px 24px;">'
            . '<p style="margin:0 0 14px;font-size:16px;font-weight:700;">Restablecimiento de contraseña</p>'
            . '<p style="margin:0 0 14px;font-size:14px;line-height:1.7;">Hola ' . $safeUser . ',</p>'
            . '<p style="margin:0 0 22px;font-size:14px;line-height:1.7;color:#334155;">Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong>TaskFlow</strong>. Para continuar, haz clic en el siguiente botón.</p>'
            . '<p style="margin:0 0 24px;text-align:center;">'
            . '<a href="' . $safeLink . '" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:700;font-size:14px;">Restablecer contraseña</a>'
            . '</p>'
            . '<p style="margin:0 0 10px;font-size:12px;line-height:1.6;color:#64748b;">Si el botón no funciona, copia y pega este enlace en tu navegador:</p>'
            . '<p style="margin:0 0 20px;font-size:12px;line-height:1.6;word-break:break-word;"><a href="' . $safeLink . '" style="color:#4f46e5;text-decoration:underline;">' . $safeLink . '</a></p>'
            . '<div style="padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">'
            . '<p style="margin:0;font-size:12px;line-height:1.7;color:#475569;"><strong>Importante:</strong> este enlace expira en 1 hora. Si no solicitaste este cambio, ignora este mensaje; tu contraseña actual seguirá siendo válida.</p>'
            . '</div>'
            . '</div>'
            . '</div>'
            . '<p style="max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.6;color:#64748b;text-align:center;">© TaskFlow · Mensaje automático, por favor no respondas a este correo.</p>'
            . '</div>';

        $mailClass = 'PHPMailer\\PHPMailer\\PHPMailer';
        $smtpClass = 'PHPMailer\\PHPMailer\\SMTP';
        $exClass = 'PHPMailer\\PHPMailer\\Exception';
        if (!class_exists($mailClass)) {
            $base = dirname(__DIR__) . '/Lib/PHPMailer/';
            foreach (['Exception.php', 'PHPMailer.php', 'SMTP.php'] as $f) {
                $p = $base . $f;
                if (is_file($p)) require_once $p;
            }
        }

        try {
            $mail = new \PHPMailer\PHPMailer\PHPMailer(true);
            $mail->CharSet = 'UTF-8';
            $mail->isSMTP();
            $mail->Host = (string) (getenv('SMTP_HOST') ?: ($_ENV['SMTP_HOST'] ?? ''));
            $mail->Port = (int) (getenv('SMTP_PORT') ?: ($_ENV['SMTP_PORT'] ?? 587));
            $mail->SMTPAuth = true;
            $mail->Username = (string) (getenv('SMTP_USER') ?: ($_ENV['SMTP_USER'] ?? ''));
            $mail->Password = (string) (getenv('SMTP_PASS') ?: ($_ENV['SMTP_PASS'] ?? ''));
            $secure = strtolower((string) (getenv('SMTP_SECURE') ?: ($_ENV['SMTP_SECURE'] ?? 'tls')));
            $mail->SMTPSecure = $secure === 'ssl' ? \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_SMTPS : \PHPMailer\PHPMailer\PHPMailer::ENCRYPTION_STARTTLS;

            $from = (string) (getenv('SMTP_FROM') ?: ($_ENV['SMTP_FROM'] ?? $mail->Username));
            $fromName = (string) (getenv('SMTP_FROM_NAME') ?: ($_ENV['SMTP_FROM_NAME'] ?? 'TaskFlow'));
            $mail->setFrom($from !== '' ? $from : 'no-reply@localhost', $fromName);
            $mail->addAddress($email, $safeName);
            $mail->isHTML(true);
            $mail->Subject = $subject;
            $mail->Body = $html;
            $mail->AltBody = $text;
            $mail->send();
        } catch (\Throwable $e) {
            error_log('Password reset mail error: ' . $e->getMessage());
        }
    }
}