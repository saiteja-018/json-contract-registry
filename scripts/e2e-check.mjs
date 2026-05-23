const base = 'http://localhost:3000/api';
const web = 'http://localhost:4173';
const apiKey = 'a-secure-test-api-key-12345';
const badKey = 'wrong';
const subject = `e2e-subject-${Date.now()}`;

const results = [];

function ok(name, pass, detail) {
  results.push({ name, pass, detail });
  if (!pass) {
    throw new Error(`${name} failed: ${detail}`);
  }
}

async function req(path, opt = {}) {
  const response = await fetch(`${base}${path}`, opt);
  const text = await response.text();
  let body = null;

  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { status: response.status, body };
}

async function run() {
  const frontendResponse = await fetch(web);
  const frontendHtml = await frontendResponse.text();
  ok('frontend reachable', frontendResponse.status === 200, `status=${frontendResponse.status}`);
  ok('frontend serves app shell', frontendHtml.includes('<div id="root"></div>'), 'root container missing');

  const health = await req('/health');
  ok('api health', health.status === 200 && health.body?.status === 'ok', JSON.stringify(health));

  const subjects = await req('/schemas/subjects');
  ok('list subjects', subjects.status === 200, JSON.stringify(subjects));
  const names = (subjects.body?.subjects ?? []).map((entry) => entry.name);
  ok('seed user-profile exists', names.includes('user-profile'), names.join(','));
  ok('seed order-event exists', names.includes('order-event'), names.join(','));

  const versions = await req('/schemas/user-profile/versions');
  ok('seed versions list', versions.status === 200 && JSON.stringify(versions.body?.versions) === JSON.stringify([1, 2]), JSON.stringify(versions));

  const getV1 = await req('/schemas/user-profile/versions/1');
  ok('get seed version', getV1.status === 200 && getV1.body?.version === 1, JSON.stringify(getV1));

  const getMissing = await req('/schemas/user-profile/versions/999');
  ok('missing version 404', getMissing.status === 404, JSON.stringify(getMissing));

  const schemaV1 = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' }
    },
    required: ['id']
  };

  const schemaV2 = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string' }
    },
    required: ['id']
  };

  const schemaBad = {
    type: 'object',
    properties: {
      email: { type: 'string' }
    },
    required: ['email']
  };

  const noKey = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schema: schemaV1 })
  });
  ok('mutating route rejects missing key', noKey.status === 401, JSON.stringify(noKey));

  const invalidKey = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': badKey },
    body: JSON.stringify({ schema: schemaV1 })
  });
  ok('mutating route rejects invalid key', invalidKey.status === 401, JSON.stringify(invalidKey));

  const createV1 = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ schema: schemaV1 })
  });
  ok('create version 1', createV1.status === 201 && createV1.body?.version === 1, JSON.stringify(createV1));

  const createV2 = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ schema: schemaV2 })
  });
  ok('create compatible version 2', createV2.status === 201 && createV2.body?.version === 2, JSON.stringify(createV2));

  const createIncompatible = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ schema: schemaBad })
  });
  ok('reject incompatible schema', createIncompatible.status === 409, JSON.stringify(createIncompatible));

  const compatGood = await req(`/schemas/${subject}/compatibility`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string' },
          country: { type: 'string' }
        },
        required: ['id']
      }
    })
  });
  ok('compatibility endpoint true case', compatGood.status === 200 && compatGood.body?.is_compatible === true, JSON.stringify(compatGood));

  const compatBad = await req(`/schemas/${subject}/compatibility`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ schema: schemaBad })
  });
  ok('compatibility endpoint false case', compatBad.status === 200 && compatBad.body?.is_compatible === false, JSON.stringify(compatBad));

  const validPayload = await req('/validate/order-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventId: 'evt-1', amount: 22, currency: 'USD' })
  });
  ok('payload validate valid', validPayload.status === 200 && validPayload.body?.status === 'valid', JSON.stringify(validPayload));

  const invalidPayload = await req('/validate/order-event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ eventId: 'evt-1', amount: 'bad' })
  });
  ok('payload validate invalid', invalidPayload.status === 400 && invalidPayload.body?.status === 'invalid' && Array.isArray(invalidPayload.body?.errors), JSON.stringify(invalidPayload));

  const softDelete = await req(`/schemas/${subject}/versions/2`, {
    method: 'DELETE',
    headers: { 'X-API-KEY': apiKey }
  });
  ok('soft delete version', softDelete.status === 204, JSON.stringify(softDelete));

  const fetchDeprecated = await req(`/schemas/${subject}/versions/2`);
  ok('deprecated version retrievable with flag', fetchDeprecated.status === 200 && fetchDeprecated.body?.is_deprecated === true, JSON.stringify(fetchDeprecated));

  const requiredNew = {
    type: 'object',
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      email: { type: 'string' }
    },
    required: ['id', 'email']
  };

  const compareAgainstLatestActive = await req(`/schemas/${subject}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiKey },
    body: JSON.stringify({ schema: requiredNew })
  });
  ok('after deprecating v2 compare vs v1', compareAgainstLatestActive.status === 409, JSON.stringify(compareAgainstLatestActive));

  return {
    summary: {
      total: results.length,
      passed: results.filter((item) => item.pass).length
    },
    subject,
    results
  };
}

run()
  .then((output) => {
    console.log(JSON.stringify(output, null, 2));
  })
  .catch((error) => {
    console.error(error.message);
    console.error(JSON.stringify({ summary: { total: results.length, passed: results.filter((item) => item.pass).length }, results }, null, 2));
    process.exit(1);
  });
