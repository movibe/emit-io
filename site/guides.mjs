/**
 * The guides, in both languages: change them together. Texts take `code`, **bold** and [links](url).
 * `code` names a file of snippets/, which scripts/check-examples.mjs type-checks.
 */
const readme = (name) => `https://github.com/movibe/emit-io/tree/main/packages/${name}#readme`

export const guides = [
  {
    slug: 'pino-vs-emit-io',
    en: {
      title: 'pino vs emit-io: which one to use',
      description:
        'pino is faster and more proven for plain logs in Node. emit-io adds product events and errors, and the same API in the browser, on the edge and in React Native.',
      blocks: [
        {
          p: '**Use pino** if you need only logs, in Node, and speed matters most. **Use emit-io** if the same code also sends product events and errors, or has to run outside Node. You can also use both: emit-io can write through pino.',
        },
        { h2: 'What each one does' },
        {
          table: [
            ['', 'pino', 'emit-io'],
            ['Structured logs', 'Yes', 'Yes'],
            ['Product events (PostHog, OpenPanel)', 'No', 'Yes, with typed names and properties'],
            ['Errors as issues in Sentry', 'Not by itself', 'Yes, with `captureError()`'],
            [
              'Speed, plain `info()` in Node',
              'About 2 times faster',
              '1.2 million calls per second',
            ],
            [
              'Browser',
              'Yes, without `transport()` and `destination()`',
              'Yes, with the same transports over HTTP',
            ],
            ['Cloudflare Workers and React Native', 'No package of its own', 'Yes'],
            ['Hiding secrets', 'The paths you list in `redact`', 'On by default, plus your paths'],
            ['Runtime dependencies', '11', 'None in the core'],
            ['Age', 'Many years in production', 'First release in May 2026'],
          ],
        },
        {
          p: 'The speed comes from [our own benchmark](https://github.com/movibe/emit-io/blob/main/BENCHMARKS.md), measured in May 2026 on Node 22 with an earlier version. Both are far from being the slow part of most services. If yours writes hundreds of thousands of lines per second, choose pino.',
        },
        { h2: 'Keep pino and add events and errors' },
        {
          p: 'A transport is an object with a `log()` function, so emit-io can hand every entry to the pino you already have. Your log format and pipeline stay the same, and the entries arrive with secrets already masked.',
        },
        { code: 'guide-pino.ts' },
        {
          p: 'Then replace the calls little by little. `emit.info()` keeps writing to pino, and `emit.event()` and `emit.captureError()` become available in the same object.',
        },
        { h2: 'When not to choose emit-io' },
        {
          ul: [
            'Your service only writes logs to the standard output and another program collects them. pino does that well with less.',
            'You depend on a pino plugin or on the logger built into Fastify.',
            'You want a library that many teams have used for years. emit-io is young and has a small community.',
          ],
        },
      ],
    },
    pt: {
      title: 'pino ou emit-io: qual usar',
      description:
        'O pino é mais rápido e mais testado para logs simples no Node. O emit-io inclui eventos de produto e erros, com a mesma API no navegador, na edge e no React Native.',
      blocks: [
        {
          p: '**Use o pino** se você só precisa de logs, no Node, e a velocidade vem em primeiro lugar. **Use o emit-io** se o mesmo código também envia eventos de produto e erros, ou precisa rodar fora do Node. Dá para usar os dois: o emit-io pode escrever pelo pino.',
        },
        { h2: 'O que cada um faz' },
        {
          table: [
            ['', 'pino', 'emit-io'],
            ['Logs estruturados', 'Sim', 'Sim'],
            [
              'Eventos de produto (PostHog, OpenPanel)',
              'Não',
              'Sim, com nomes e propriedades tipados',
            ],
            ['Erros como issues no Sentry', 'Não sozinho', 'Sim, com `captureError()`'],
            [
              'Velocidade, `info()` simples no Node',
              'Cerca de 2 vezes mais rápido',
              '1,2 milhão de chamadas por segundo',
            ],
            [
              'Navegador',
              'Sim, sem `transport()` e `destination()`',
              'Sim, com os mesmos transports por HTTP',
            ],
            ['Cloudflare Workers e React Native', 'Sem pacote próprio', 'Sim'],
            [
              'Esconder segredos',
              'Os caminhos que você lista em `redact`',
              'Já vem ligado, mais os seus caminhos',
            ],
            ['Dependências em produção', '11', 'Nenhuma no core'],
            ['Idade', 'Muitos anos em produção', 'Primeira versão em maio de 2026'],
          ],
        },
        {
          p: 'A velocidade vem do [nosso próprio benchmark](https://github.com/movibe/emit-io/blob/main/BENCHMARKS.md), medido em maio de 2026 no Node 22 com uma versão anterior. Na maioria dos serviços, nenhum dos dois é a parte lenta. Se o seu grava centenas de milhares de linhas por segundo, escolha o pino.',
        },
        { h2: 'Mantenha o pino e inclua eventos e erros' },
        {
          p: 'Um transport é um objeto com uma função `log()`, então o emit-io pode entregar cada entrada ao pino que você já tem. O formato dos logs e o resto do caminho continuam iguais, e as entradas chegam com os segredos já mascarados.',
        },
        { code: 'guide-pino.ts' },
        {
          p: 'Depois, troque as chamadas aos poucos. `emit.info()` continua escrevendo no pino, e `emit.event()` e `emit.captureError()` ficam disponíveis no mesmo objeto.',
        },
        { h2: 'Quando não escolher o emit-io' },
        {
          ul: [
            'Seu serviço só escreve logs na saída padrão e outro programa os coleta. O pino faz isso bem e com menos.',
            'Você depende de um plugin do pino ou do logger que já vem no Fastify.',
            'Você quer uma biblioteca que muitas equipes usam há anos. O emit-io é novo e tem uma comunidade pequena.',
          ],
        },
      ],
    },
  },
  {
    slug: 'winston-alternative-typescript',
    en: {
      title: 'A winston alternative for TypeScript',
      description:
        'How to move from winston to emit-io: the same setup in both, what each concept becomes, and when to stay with winston.',
      blocks: [
        {
          p: 'emit-io replaces winston when you want typed calls, one entry per request, and product events and errors in the same object. It keeps the idea you know: one logger and several transports, each with its own level.',
        },
        { h2: 'The same setup in both' },
        { p: 'With winston:' },
        { code: 'guide-winston-before.ts' },
        { p: 'With emit-io:' },
        { code: 'guide-winston-after.ts' },
        { sh: 'npm install emit-io-core emit-io-destinations' },
        { h2: 'What each concept becomes' },
        {
          table: [
            ['winston', 'emit-io'],
            ['`transports`', '`transports`'],
            ['`level` of a transport', '`minLevel` of a transport'],
            ['`format.json()`', '`JSONTransport`'],
            ['`format.colorize()` and `format.simple()`', '`ConsoleTransport` with `pretty: true`'],
            ['A custom `format`', 'A plugin: a function that changes or drops the entry'],
            ['`logger.child({ requestId })`', '`emit.child({ requestId })`'],
            [
              '`transports.Http`',
              '`HTTPTransport`, which sends in batches and tries again after a failure',
            ],
          ],
        },
        { h2: 'What changes in the output' },
        {
          ul: [
            'The fields you pass go inside `context`, not next to the message. Update the queries and alerts that read them.',
            '`FileTransport` writes one file per day and `maxFiles` deletes the oldest. winston can also rotate by size.',
            'Passwords, tokens, cards and emails are masked by default. Use `mask: false` to turn it off.',
            'The levels are debug, info, warn, error and fatal. There are no custom levels.',
          ],
        },
        { h2: 'When to stay with winston' },
        {
          p: 'Stay if you use one of its many community transports, custom levels, or its handling of uncaught exceptions, which emit-io does not have. For logs only and maximum speed, look at pino first: [pino vs emit-io](guide:pino-vs-emit-io).',
        },
      ],
    },
    pt: {
      title: 'Uma alternativa ao winston para TypeScript',
      description:
        'Como trocar o winston pelo emit-io: a mesma configuração nos dois, o que cada conceito vira e quando continuar com o winston.',
      blocks: [
        {
          p: 'O emit-io substitui o winston quando você quer chamadas tipadas, uma entrada por requisição, e eventos de produto e erros no mesmo objeto. A ideia que você conhece continua: um logger e vários transports, cada um com o seu nível.',
        },
        { h2: 'A mesma configuração nos dois' },
        { p: 'Com o winston:' },
        { code: 'guide-winston-before.ts' },
        { p: 'Com o emit-io:' },
        { code: 'guide-winston-after.ts' },
        { sh: 'npm install emit-io-core emit-io-destinations' },
        { h2: 'O que cada conceito vira' },
        {
          table: [
            ['winston', 'emit-io'],
            ['`transports`', '`transports`'],
            ['`level` de um transport', '`minLevel` de um transport'],
            ['`format.json()`', '`JSONTransport`'],
            ['`format.colorize()` e `format.simple()`', '`ConsoleTransport` com `pretty: true`'],
            ['Um `format` próprio', 'Um plugin: uma função que muda ou descarta a entrada'],
            ['`logger.child({ requestId })`', '`emit.child({ requestId })`'],
            [
              '`transports.Http`',
              '`HTTPTransport`, que envia em lotes e tenta de novo após uma falha',
            ],
          ],
        },
        { h2: 'O que muda na saída' },
        {
          ul: [
            'Os campos que você passa ficam dentro de `context`, não ao lado da mensagem. Atualize as buscas e os alertas que leem esses campos.',
            'O `FileTransport` grava um arquivo por dia, e `maxFiles` apaga os mais antigos. O winston também consegue dividir por tamanho.',
            'Senhas, tokens, cartões e emails são mascarados por padrão. Use `mask: false` para desligar.',
            'Os níveis são debug, info, warn, error e fatal. Não há níveis próprios.',
          ],
        },
        { h2: 'Quando continuar com o winston' },
        {
          p: 'Continue se você usa um dos muitos transports da comunidade, níveis próprios ou a captura de exceções não tratadas, que o emit-io não tem. Só para logs e com velocidade máxima, veja o pino primeiro: [pino ou emit-io](guide:pino-vs-emit-io).',
        },
      ],
    },
  },
  {
    slug: 'posthog-and-sentry-one-api',
    en: {
      title: 'Send to PostHog and Sentry with one API',
      description:
        'Set up PostHog and Sentry behind one TypeScript object: product events, errors and logs, with one consent switch. With the code for a Node server.',
      blocks: [
        {
          p: 'Create one `emit` object with a provider for each tool. `emit.event()` goes to PostHog, `emit.captureError()` creates an issue in Sentry and `emit.info()` stays in your logs. Your code does not import either SDK again.',
        },
        { sh: 'npm install emit-io-core emit-io-destinations @sentry/node' },
        { code: 'emit.ts' },
        { h2: 'Use it' },
        { code: 'guide-posthog-sentry-calls.ts' },
        { h2: 'What each tool gets' },
        {
          table: [
            ['Call', 'PostHog', 'Sentry'],
            ['`emit.event()`', 'Event', 'Breadcrumb of the next error'],
            ['`emit.captureError()`', '`$exception` event', 'Issue'],
            ['`emit.setUser()`', 'Properties of the person', 'User of the next errors'],
            [
              '`emit.setContext()`',
              'Properties of the next events',
              'Extra data of the next errors',
            ],
            [
              '`emit.info()`, `emit.error()`',
              'Nothing',
              'Nothing, unless you add `SentryTransport`',
            ],
          ],
        },
        {
          p: '`emit.error()` is only a log level. Use `captureError()` for what should become an issue.',
        },
        { h2: 'Consent in one place' },
        {
          p: '`emit.setConsent({ analytics: false })` stops the events and users of every provider. `errors: false` does the same for errors. What happens without consent is dropped, not kept for later.',
        },
        { h2: 'Do you need both tools?' },
        {
          p: 'Maybe not. PostHog now has its own [error tracking](https://posthog.com/docs/error-tracking) and [logs](https://posthog.com/docs/logs). If you use only PostHog, its SDK is enough. emit-io helps when you have more than one tool, want to change one without touching your code, or need the same calls on the server, in the browser and in an app.',
        },
      ],
    },
    pt: {
      title: 'PostHog e Sentry com uma só API',
      description:
        'Configure PostHog e Sentry atrás de um só objeto TypeScript: eventos de produto, erros e logs, com um só controle de consentimento. Com o código para um servidor Node.',
      blocks: [
        {
          p: 'Crie um objeto `emit` com um provider para cada ferramenta. `emit.event()` vai para o PostHog, `emit.captureError()` cria uma issue no Sentry e `emit.info()` fica nos seus logs. Seu código não importa mais nenhum dos dois SDKs.',
        },
        { sh: 'npm install emit-io-core emit-io-destinations @sentry/node' },
        { code: 'emit.ts' },
        { h2: 'Como usar' },
        { code: 'guide-posthog-sentry-calls.ts' },
        { h2: 'O que cada ferramenta recebe' },
        {
          table: [
            ['Chamada', 'PostHog', 'Sentry'],
            ['`emit.event()`', 'Evento', 'Breadcrumb do próximo erro'],
            ['`emit.captureError()`', 'Evento `$exception`', 'Issue'],
            ['`emit.setUser()`', 'Propriedades da pessoa', 'Usuário dos próximos erros'],
            [
              '`emit.setContext()`',
              'Propriedades dos próximos eventos',
              'Dados extras dos próximos erros',
            ],
            [
              '`emit.info()`, `emit.error()`',
              'Nada',
              'Nada, a menos que você inclua o `SentryTransport`',
            ],
          ],
        },
        {
          p: '`emit.error()` é só um nível de log. Use `captureError()` no que deve virar issue.',
        },
        { h2: 'Consentimento em um só lugar' },
        {
          p: '`emit.setConsent({ analytics: false })` para os eventos e usuários de todos os providers. `errors: false` faz o mesmo com os erros. O que acontece sem consentimento é descartado, não guardado para depois.',
        },
        { h2: 'Você precisa das duas ferramentas?' },
        {
          p: 'Talvez não. O PostHog agora tem [rastreamento de erros](https://posthog.com/docs/error-tracking) e [logs](https://posthog.com/docs/logs) próprios. Se você usa só o PostHog, o SDK dele basta. O emit-io ajuda quando há mais de uma ferramenta, quando você quer trocar uma sem mexer no código, ou quando precisa das mesmas chamadas no servidor, no navegador e em um app.',
        },
      ],
    },
  },
  {
    slug: 'nextjs-structured-logging',
    en: {
      title: 'Structured logging and analytics in Next.js',
      description:
        'One log entry per request, server errors and product events in the Next.js App Router, with code for route handlers and instrumentation.ts.',
      blocks: [
        {
          p: 'Wrap a route handler with `instrumentRoute` and every request ends in one entry with its id, status, duration and what you added on the way. `onRequestError` covers what happens outside the handlers. It works with Next.js 14, 15 and 16.',
        },
        { sh: 'npm install emit-io-core emit-io-next emit-io-destinations' },
        { h2: 'Create the logger' },
        {
          p: 'This one writes JSON to the standard output, where Vercel and most hosts collect it, and sends product events to PostHog.',
        },
        { code: 'next/lib/emit.ts' },
        { h2: 'Log a route handler' },
        { code: 'next/app/api/checkout/route.ts' },
        {
          p: '`emit.set()` adds fields to the entry that ends the request, so you search once and find the order, the status and the time together. `after()` needs Next.js 15.1. It matters on serverless hosts, which may freeze the function as soon as the response leaves.',
        },
        { h2: 'Catch the errors of pages and server actions' },
        { code: 'next/instrumentation.ts' },
        {
          p: 'This hook exists since Next.js 15. An error in a wrapped route appears twice: once as `route_failed` and once as `request_failed`. These are log entries, not issues in Sentry.',
        },
        { h2: 'Add Sentry' },
        {
          p: 'Set up `@sentry/nextjs` as its documentation says, and add `new SentryProvider({ sentry: Sentry })` to the providers. Import the namespace from `@sentry/nextjs`, not from `@sentry/node`: Next.js also builds `instrumentation.ts` for the edge, where `@sentry/node` does not compile. The rest is in [PostHog and Sentry with one API](guide:posthog-and-sentry-one-api).',
        },
        { h2: 'Middleware is now called proxy' },
        {
          p:
            'Next.js 16 [renamed `middleware.ts` to `proxy.ts`](https://nextjs.org/docs/app/api-reference/file-conventions/proxy). `withLogger` of `emit-io-next` works in both. Use it to log every request and count page views, and see [its documentation](' +
            readme('next') +
            ') for the options.',
        },
        { h2: 'When you need less' },
        {
          p:
            'If you want only JSON logs from Node route handlers, pino is enough. If you want traces of every database call, use OpenTelemetry. [emit-io-otel](' +
            readme('otel') +
            ') connects the two.',
        },
      ],
    },
    pt: {
      title: 'Logs estruturados e analytics no Next.js',
      description:
        'Uma entrada de log por requisição, erros do servidor e eventos de produto no App Router do Next.js, com código para route handlers e instrumentation.ts.',
      blocks: [
        {
          p: 'Envolva um route handler com `instrumentRoute` e cada requisição termina em uma entrada com id, status, duração e o que você acrescentou no caminho. `onRequestError` cobre o que acontece fora dos handlers. Funciona no Next.js 14, 15 e 16.',
        },
        { sh: 'npm install emit-io-core emit-io-next emit-io-destinations' },
        { h2: 'Crie o logger' },
        {
          p: 'Este escreve JSON na saída padrão, onde a Vercel e a maioria das hospedagens coletam, e envia os eventos de produto ao PostHog.',
        },
        { code: 'next/lib/emit.ts' },
        { h2: 'Registre um route handler' },
        { code: 'next/app/api/checkout/route.ts' },
        {
          p: '`emit.set()` acrescenta campos à entrada que encerra a requisição, então você busca uma vez e encontra o pedido, o status e o tempo juntos. `after()` precisa do Next.js 15.1. Ele faz diferença em hospedagens serverless, que podem congelar a função assim que a resposta sai.',
        },
        { h2: 'Capture os erros de páginas e server actions' },
        { code: 'next/instrumentation.ts' },
        {
          p: 'Esse gancho existe desde o Next.js 15. Um erro em uma rota envolvida aparece duas vezes: como `route_failed` e como `request_failed`. São entradas de log, não issues no Sentry.',
        },
        { h2: 'Inclua o Sentry' },
        {
          p: 'Configure o `@sentry/nextjs` como a documentação dele explica e inclua `new SentryProvider({ sentry: Sentry })` nos providers. Importe de `@sentry/nextjs`, não de `@sentry/node`: o Next.js também monta o `instrumentation.ts` para a edge, onde o `@sentry/node` não compila. O resto está em [PostHog e Sentry com uma só API](guide:posthog-and-sentry-one-api).',
        },
        { h2: 'O middleware agora se chama proxy' },
        {
          p:
            'O Next.js 16 [renomeou `middleware.ts` para `proxy.ts`](https://nextjs.org/docs/app/api-reference/file-conventions/proxy). O `withLogger` do `emit-io-next` funciona nos dois. Use-o para registrar todas as requisições e contar visitas, e veja as opções na [documentação](' +
            readme('next') +
            ').',
        },
        { h2: 'Quando você precisa de menos' },
        {
          p:
            'Se você quer só logs em JSON de route handlers no Node, o pino basta. Se quer o rastro de cada consulta ao banco, use OpenTelemetry. O [emit-io-otel](' +
            readme('otel') +
            ') liga os dois.',
        },
      ],
    },
  },
  {
    slug: 'llm-cost-tracking-typescript',
    en: {
      title: 'Track LLM token cost in TypeScript',
      description:
        'Log the tokens, time, tools and cost of each LLM call from the AI SDK, Anthropic or OpenAI, and add them up by feature or request.',
      blocks: [
        {
          p: 'LLM APIs answer with token counts, not with money. `emit-io-ai` reads those counts, applies the prices you give it and writes one log entry per answer, with the total also in the entry of the request. Prompts and answers are not logged unless you ask.',
        },
        { sh: 'npm install emit-io-core emit-io-ai' },
        { h2: 'Set the prices and add up by feature' },
        { code: 'guide-ai-cost.ts' },
        {
          p: 'There is no built-in price list, because it would go stale without notice. When a model has no price, the cost is left out instead of being too low, and `incomplete` tells you which totals miss a run. Cached tokens have their own price.',
        },
        { h2: 'With the AI SDK' },
        {
          p: 'Register the telemetry once, when the app starts. `functionId` becomes the name of the run. This is for AI SDK 7.',
        },
        { code: 'ai-sdk.ts' },
        { h2: 'With the OpenAI or Anthropic SDK' },
        { p: 'Pass `ai.fetch` to the client. Streams are included.' },
        { code: 'ai-openai.ts' },
        {
          ul: [
            'Streams of Chat Completions report tokens only with `stream_options: { include_usage: true }`.',
            'Each retry of the SDK is a call of its own, as it is in your bill.',
            'Do not use the telemetry and `ai.fetch` on the same calls, or they count twice.',
          ],
        },
        { h2: 'emit-io or an LLM platform?' },
        {
          p: 'Platforms such as Langfuse or the LLM analytics of PostHog store prompts, compare versions and run evaluations. emit-io does none of that. It gives you cost and failures in the logs you already have, and with `event` it also feeds the AI dashboards of PostHog and OpenPanel. The totals are an estimate from your prices: the invoice of the provider is the final number.',
        },
      ],
    },
    pt: {
      title: 'Quanto custa cada chamada de IA em TypeScript',
      description:
        'Registre tokens, tempo, ferramentas e custo de cada chamada de IA do AI SDK, Anthropic ou OpenAI, e some por funcionalidade ou requisição.',
      blocks: [
        {
          p: 'As APIs de IA respondem com a contagem de tokens, não com o valor em dinheiro. O `emit-io-ai` lê essa contagem, aplica os preços que você informa e grava uma entrada de log por resposta, com o total também na entrada da requisição. Prompts e respostas não são registrados, a menos que você peça.',
        },
        { sh: 'npm install emit-io-core emit-io-ai' },
        { h2: 'Informe os preços e some por funcionalidade' },
        { code: 'guide-ai-cost.ts' },
        {
          p: 'Não há uma lista de preços embutida, porque ela ficaria velha sem aviso. Quando um modelo não tem preço, o custo fica de fora em vez de aparecer menor do que é, e `incomplete` mostra em quais totais falta alguma execução. Tokens vindos do cache têm preço próprio.',
        },
        { h2: 'Com o AI SDK' },
        {
          p: 'Registre a telemetria uma vez, quando o app inicia. O `functionId` vira o nome da execução. Vale para o AI SDK 7.',
        },
        { code: 'ai-sdk.ts' },
        { h2: 'Com o SDK da OpenAI ou da Anthropic' },
        { p: 'Passe `ai.fetch` ao cliente. Respostas em stream também contam.' },
        { code: 'ai-openai.ts' },
        {
          ul: [
            'Streams de Chat Completions só informam tokens com `stream_options: { include_usage: true }`.',
            'Cada nova tentativa do SDK é uma chamada separada, como na sua fatura.',
            'Não use a telemetria e o `ai.fetch` nas mesmas chamadas, ou elas contam em dobro.',
          ],
        },
        { h2: 'emit-io ou uma plataforma de IA?' },
        {
          p: 'Plataformas como Langfuse ou a análise de IA do PostHog guardam prompts, comparam versões e rodam avaliações. O emit-io não faz nada disso. Ele mostra custo e falhas nos logs que você já tem e, com `event`, também alimenta os painéis de IA do PostHog e do OpenPanel. Os totais são uma estimativa com os seus preços: o número final é o da fatura do provedor.',
        },
      ],
    },
  },
  {
    slug: 'react-native-logging-analytics',
    en: {
      title: 'Logging and analytics in React Native',
      description:
        'Screens, events, errors and logs of a React Native or Expo app with one API, the same one as on your server.',
      blocks: [
        {
          p: 'Give your app one `emit` object and use the hooks of `emit-io-react-native` for screens, events and errors. It works with React Navigation and Expo Router, and the calls are the same as on your server.',
        },
        { sh: 'npm install emit-io-core emit-io-react-native emit-io-destinations' },
        { h2: 'Create the logger' },
        {
          p:
            'Product events go to OpenPanel here, through its own React Native SDK ([how to install it](' +
            readme('destinations') +
            ')). PostHog works the same way: pass the client of its SDK to `PostHogProvider`.',
        },
        { code: 'guide-react-native-setup.ts' },
        {
          p: 'Send logs to your own server, not straight to Axiom or Datadog: anyone can read a key from the app. `HTTPTransport` sends them in batches and tries again after a failure, but it keeps them only in memory, so what was not sent is lost when the app closes.',
        },
        { h2: 'Use the hooks' },
        { code: 'react-native.tsx' },
        {
          ul: [
            '`useNavigationTracking()` tracks every screen of React Navigation, and `useExpoRouterTracking()` those of Expo Router.',
            '`trackAppState` records when the app goes to the background and comes back.',
            '`useCaptureError()` sends an error to the logs and to the tools that track errors.',
          ],
        },
        { h2: 'What it does not do' },
        {
          p:
            'emit-io does not catch native crashes and does not read source maps. For that keep the Sentry SDK for React Native, and pass it to `SentryProvider` so that `captureError()` uses it. See the [documentation of emit-io-react-native](' +
            readme('react-native') +
            ') for all the hooks.',
        },
      ],
    },
    pt: {
      title: 'Logs e analytics no React Native',
      description:
        'Telas, eventos, erros e logs de um app React Native ou Expo com uma só API, a mesma do seu servidor.',
      blocks: [
        {
          p: 'Dê ao seu app um objeto `emit` e use os hooks do `emit-io-react-native` para telas, eventos e erros. Funciona com React Navigation e Expo Router, e as chamadas são as mesmas do seu servidor.',
        },
        { sh: 'npm install emit-io-core emit-io-react-native emit-io-destinations' },
        { h2: 'Crie o logger' },
        {
          p:
            'Aqui os eventos de produto vão para o OpenPanel, pelo SDK dele para React Native ([como instalar](' +
            readme('destinations') +
            ')). O PostHog funciona do mesmo jeito: passe o cliente do SDK dele ao `PostHogProvider`.',
        },
        { code: 'guide-react-native-setup.ts' },
        {
          p: 'Envie os logs ao seu próprio servidor, não direto ao Axiom ou ao Datadog: qualquer pessoa consegue ler uma chave dentro do app. O `HTTPTransport` envia em lotes e tenta de novo após uma falha, mas guarda tudo só na memória, então o que não foi enviado se perde quando o app fecha.',
        },
        { h2: 'Use os hooks' },
        { code: 'react-native.tsx' },
        {
          ul: [
            '`useNavigationTracking()` registra todas as telas do React Navigation, e `useExpoRouterTracking()`, as do Expo Router.',
            '`trackAppState` registra quando o app vai para segundo plano e volta.',
            '`useCaptureError()` envia um erro aos logs e às ferramentas que rastreiam erros.',
          ],
        },
        { h2: 'O que ele não faz' },
        {
          p:
            'O emit-io não captura falhas nativas e não lê source maps. Para isso, mantenha o SDK do Sentry para React Native e passe-o ao `SentryProvider`, para que o `captureError()` o use. Veja todos os hooks na [documentação do emit-io-react-native](' +
            readme('react-native') +
            ').',
        },
      ],
    },
  },
]

export const labels = {
  en: {
    guides: 'Guides',
    others: 'Other guides',
    markdown: 'This page in Markdown',
    updated: 'Written for version {version}.',
  },
  pt: {
    guides: 'Guias',
    others: 'Outros guias',
    markdown: 'Esta página em Markdown',
    updated: 'Escrito para a versão {version}.',
  },
}
