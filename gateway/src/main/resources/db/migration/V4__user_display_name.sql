-- Имя пользователя для экрана настроек профиля. Может быть пустым.
ALTER TABLE users ADD COLUMN display_name VARCHAR(80);
