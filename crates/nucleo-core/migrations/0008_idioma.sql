-- Idioma da interface por usuário (pt-BR, en, es). NULL = ainda não escolheu: a tela usa o
-- último idioma usado neste computador e grava na primeira escolha.
ALTER TABLE users ADD COLUMN language TEXT
    CHECK (language IS NULL OR language IN ('pt-BR', 'en', 'es'));
