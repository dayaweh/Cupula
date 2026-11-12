# ADR 0007: Escolhas dentro da stack sugerida

Data: 11/11/2026. Estado: aceito.

- Servidor: Hono com `@hono/zod-openapi`. Os cabeçalhos de segurança são do próprio Hono; `helmet` é específico de Express e não é usado.
- Canvas do Quadro dos Sonhos: Konva (licença MIT). tldraw exige licença comercial para remover a marca; React Flow é voltado a grafos.
- Gráficos: Recharts, por ser SVG e aceitar os tokens do design system. Mapa de calor e radar em SVG próprio.
- Mensageria: Telegram e ntfy. A API oficial do WhatsApp exige conta Business e tem custo; fica fora até decisão contrária.
- Busca semântica e transcrição de áudio: interfaces definidas, sem provedor ligado. A integração fica com o dono do produto.
- Celular: o servidor escuta só em `127.0.0.1`. Acesso pelo celular fica para depois, por Tailscale, sem abrir porta na rede.
