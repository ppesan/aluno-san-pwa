
const CACHE_PREFIX = "aluno-san";
const CACHE_VERSION = "v20261127-1";

const STATIC_CACHE = `${CACHE_PREFIX}-${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_PREFIX}-${CACHE_VERSION}-runtime`;

// Arquivos essenciais do aplicativo

const CORE_ASSETS = [
  "/",
  "/index.html",
  "/style.css",
  "/app.js",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/instalar/",
  "/calculadora/",
  "/calculadora/index.html",
  "/calculadora/simulador.html",
  "/calculadora/parciais.html",
  "/monitoria/",
  "/turma/"
];

// Instalação do Service Worker

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {

    const cache = await caches.open(STATIC_CACHE);

    const results = await Promise.allSettled(
      CORE_ASSETS.map((url) =>
        cache.add(
          new Request(url, {
            cache: "reload"
          })
        )
      )
    );

    results.forEach((result, index) => {
      if (result.status === "rejected") {
        console.warn(
          "Falha ao armazenar:",
          CORE_ASSETS[index],
          result.reason
        );
      }
    });

  })());
});

// Ativação e limpeza dos caches antigos

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {

    const keys = await caches.keys();

    await Promise.all(
      keys
        .filter((key) =>
          key.startsWith(CACHE_PREFIX + "-") &&
          key !== STATIC_CACHE &&
          key !== RUNTIME_CACHE
        )
        .map((key) => caches.delete(key))
    );

    await self.clients.claim();

    const clients = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    clients.forEach((client) => {
      client.postMessage({
        type: "SW_ACTIVATED",
        version: CACHE_VERSION
      });
    });

  })());
});

// Atualização solicitada pelo usuário

self.addEventListener("message", (event) => {

  if (
    event.data &&
    event.data.type === "SKIP_WAITING"
  ) {
    event.waitUntil(self.skipWaiting());
  }

});

// Verifica se a requisição pertence ao aplicativo

function isSameOrigin(request) {

  try {
    return new URL(request.url).origin ===
      self.location.origin;
  } catch {
    return false;
  }

}

// Identifica navegação entre páginas

function isNavigation(request) {
  return request.mode === "navigate";
}

// Identifica arquivos estáticos

function isStaticAsset(request) {

  const url = new URL(request.url);

  return (
    request.method === "GET" &&
    isSameOrigin(request) &&
    /\.(js|css|png|jpg|jpeg|svg|webp|ico|json|woff|woff2)$/i
      .test(url.pathname)
  );

}

// Identifica serviços do Google

function isGoogleService(url) {

  const host = url.hostname;

  return (
    host === "google.com" ||
    host.endsWith(".google.com") ||
    host === "googleusercontent.com" ||
    host.endsWith(".googleusercontent.com")
  );

}

// Procura o arquivo nos caches da versão atual

async function findCached(request, ignoreSearch = false) {

  const runtime = await caches.open(RUNTIME_CACHE);

  const runtimeResponse = await runtime.match(
    request,
    { ignoreSearch }
  );

  if (runtimeResponse) {
    return runtimeResponse;
  }

  const staticCache = await caches.open(STATIC_CACHE);

  return await staticCache.match(
    request,
    { ignoreSearch }
  );

}

// Página de contingência para navegação offline

function offlineResponse() {

  return new Response(
    `<!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport"
            content="width=device-width, initial-scale=1.0">
      <title>Sem conexão • aluno.san</title>

      <style>
        body {
          margin: 0;
          padding: 40px 20px;
          background: #F0F4EE;
          color: #181617;
          font-family: Arial, sans-serif;
          text-align: center;
        }

        h1 {
          color: #006633;
        }

        p {
          line-height: 1.6;
        }

        a, button {
          display: inline-block;
          background: #43933C;
          color: #fff;
          padding: 14px 22px;
          margin: 8px;
          border: 0;
          border-radius: 10px;
          text-decoration: none;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
        }
      </style>
    </head>

    <body>

      <h1>📡 Sem conexão</h1>

      <p>
        Esta página ainda não está disponível offline.
      </p>

      <p>
        Verifique sua conexão com a internet
        e tente novamente.
      </p>

      <button onclick="location.reload()">
        Tentar novamente
      </button>

      <a href="/">Voltar ao início</a>

    </body>
    </html>`,

    {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=UTF-8"
      }
    }
  );

}

// Estratégia: internet primeiro, cache como alternativa

async function networkFirst(request) {

  const cache = await caches.open(RUNTIME_CACHE);

  try {

    const fresh = await fetch(request, {
      cache: "no-store"
    });

    if (
      fresh &&
      fresh.ok &&
      isSameOrigin(request)
    ) {
      try {
        await cache.put(request, fresh.clone());
      } catch (error) {
        console.warn("Falha ao atualizar cache:", error);
      }
    }

    if (fresh.status >= 500) {

      const cached = await findCached(request);

      if (cached) return cached;

    }

    return fresh;

  } catch {

    const cached = await findCached(request);

    if (cached) return cached;

    if (isNavigation(request)) {

      const url = new URL(request.url);

      // Permite recuperar páginas da calculadora
      // mesmo quando possuem parâmetros na URL.

      if (
        url.pathname === "/calculadora/" ||
        url.pathname === "/calculadora/index.html" ||
        url.pathname === "/calculadora/simulador.html" ||
        url.pathname === "/calculadora/parciais.html"
      ) {

        const offlinePage = await findCached(
          request,
          true
        );

        if (offlinePage) return offlinePage;

      }

      return offlineResponse();

    }

    return Response.error();

  }

}

// Estratégia para arquivos estáticos:
// cache imediato com atualização em segundo plano

function staleWhileRevalidate(event) {

  const request = event.request;

  const networkPromise = (async () => {

    try {

      const fresh = await fetch(request, {
        cache: "no-store"
      });

      if (fresh && fresh.ok) {

        try {

          const cache = await caches.open(RUNTIME_CACHE);

          await cache.put(
            request,
            fresh.clone()
          );

        } catch (error) {

          console.warn(
            "Falha ao atualizar arquivo:",
            error
          );

        }

      }

      return fresh;

    } catch {

      return null;

    }

  })();

  event.waitUntil(
    networkPromise.then(() => undefined)
  );

  return (async () => {

    const cached = await findCached(request);

    if (cached) return cached;

    const fresh = await networkPromise;

    return fresh || Response.error();

  })();

}

// Gerenciamento das requisições

self.addEventListener("fetch", (event) => {

  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (
    url.protocol !== "https:" &&
    url.protocol !== "http:"
  ) {
    return;
  }

  // Google Sheets e demais serviços do Google:
  // sempre consultar a internet.

  if (isGoogleService(url)) {

    event.respondWith(
      fetch(request, {
        cache: "no-store"
      })
    );

    return;

  }

  // Serviços externos não são armazenados.

  if (!isSameOrigin(request)) {
    return;
  }

  // Páginas HTML: priorizar versão atualizada.

  if (isNavigation(request)) {

    event.respondWith(
      networkFirst(request)
    );

    return;

  }

  // JavaScript, CSS e manifesto:
  // priorizar versões atualizadas.

  if (
    /\.(js|css|json)$/i.test(url.pathname)
  ) {

    event.respondWith(
      networkFirst(request)
    );

    return;

  }

  // Imagens, fontes e outros arquivos estáticos.

  if (isStaticAsset(request)) {

    event.respondWith(
      staleWhileRevalidate(event)
    );

    return;

  }

  event.respondWith(
    networkFirst(request)
  );

});
