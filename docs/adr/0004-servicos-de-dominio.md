# ADR 0004: Serviços de domínio como único caminho de escrita

Data: 11/11/2026. Estado: aceito.

## Decisão

Interface, API REST, servidor MCP, agente de IA e agendador chamam os mesmos serviços em `packages/domain`. Cada chamada leva um contexto (`userId`, ator, id da requisição). Toda alteração roda em transação e grava em `activity_log` o estado anterior e o posterior, o que sustenta o Desfazer.

## Motivo

Uma regra de negócio, um lugar. Permissões por módulo, cotas por usuário e auditoria passam a ser aplicadas em um ponto só.

## Consequências

Rotas não acessam o banco. Módulos novos registram suas entidades no registro central para ganhar vínculos, tags, anexos, busca e desfazer.
