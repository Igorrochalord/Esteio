-- Senha provisória (pessoa criada por um administrador, importada de planilha ou com senha
-- redefinida): quem entra com ela precisa trocar antes de usar o sistema.
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
