/**
 * Zod sem compilação de validadores. Por padrão o Zod testa `new Function('')` para gerar
 * validadores rápidos; a CSP do app proíbe `eval`, então o teste falha e o navegador
 * registra uma violação de CSP a cada abertura. Com `jitless`, o teste nem acontece.
 *
 * Precisa rodar antes da primeira validação, por isso é o primeiro import de `main.tsx`.
 */
import { z } from 'zod';

z.config({ jitless: true });
