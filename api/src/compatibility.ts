export type CompatibilityMode = 'BACKWARD' | 'FORWARD' | 'FULL' | 'NONE';
export type CompatibilityDirection = 'backward' | 'forward';

type JsonSchema = Record<string, any>;

type SchemaNode = {
  type: string[];
  required: boolean;
  hasDefault: boolean;
  schema: JsonSchema;
};

function normalizeType(value: unknown, schema: JsonSchema): string[] {
  if (Array.isArray(value)) {
    return value.map((entry) => String(entry));
  }

  if (typeof value === 'string') {
    return [value];
  }

  if (schema.properties || schema.items) {
    return [schema.type ? String(schema.type) : 'object'];
  }

  return ['any'];
}

function getSchemaType(schema: JsonSchema): string[] {
  return normalizeType(schema.type, schema);
}

function isObjectType(types: string[]): boolean {
  return types.includes('object') || types.includes('any');
}

function isArrayType(types: string[]): boolean {
  return types.includes('array');
}

function isNumericPair(left: string, right: string): boolean {
  return (left === 'integer' || left === 'number') && (right === 'integer' || right === 'number');
}

function isTypeCompatible(oldType: string, newType: string, direction: CompatibilityDirection): boolean {
  if (oldType === 'any' || newType === 'any') {
    return true;
  }

  if (oldType === newType) {
    return true;
  }

  if (isNumericPair(oldType, newType)) {
    if (direction === 'backward') {
      return oldType === 'integer' && newType === 'number';
    }

    return oldType === 'number' && newType === 'integer';
  }

  return false;
}

function hasDefaultValue(schema: JsonSchema): boolean {
  return Object.prototype.hasOwnProperty.call(schema, 'default');
}

function requiredProperties(schema: JsonSchema): Set<string> {
  return new Set(Array.isArray(schema.required) ? schema.required.map((entry) => String(entry)) : []);
}

function flattenSchema(schema: JsonSchema, path = ''): Map<string, SchemaNode> {
  const flat = new Map<string, SchemaNode>();
  const type = getSchemaType(schema);

  if (isObjectType(type) && schema.properties && typeof schema.properties === 'object') {
    const required = requiredProperties(schema);

    for (const [key, childSchema] of Object.entries<JsonSchema>(schema.properties)) {
      const childPath = path ? `${path}.${key}` : key;
      flat.set(childPath, {
        type: getSchemaType(childSchema),
        required: required.has(key),
        hasDefault: hasDefaultValue(childSchema),
        schema: childSchema
      });

      const nested = flattenSchema(childSchema, childPath);
      for (const [nestedPath, value] of nested.entries()) {
        flat.set(nestedPath, value);
      }
    }
  }

  if (isArrayType(type) && schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
    const childPath = path ? `${path}[]` : '[]';
    flat.set(childPath, {
      type: getSchemaType(schema.items),
      required: true,
      hasDefault: hasDefaultValue(schema.items),
      schema: schema.items
    });

    const nested = flattenSchema(schema.items, childPath);
    for (const [nestedPath, value] of nested.entries()) {
      flat.set(nestedPath, value);
    }
  }

  return flat;
}

function compareObjects(oldSchema: JsonSchema, newSchema: JsonSchema, direction: CompatibilityDirection, path = ''): { compatible: boolean; reason?: string } {
  const oldType = getSchemaType(oldSchema);
  const newType = getSchemaType(newSchema);

  if (oldType.length > 0 && newType.length > 0) {
    const sharedTypes = oldType.filter((entry) => newType.includes(entry));
    const numericCompat = oldType.some((entry) => newType.some((candidate) => isTypeCompatible(entry, candidate, direction)));

    if (sharedTypes.length === 0 && !numericCompat) {
      return { compatible: false, reason: `${path || 'root'} type changed from ${oldType.join('|')} to ${newType.join('|')}` };
    }
  }

  if (isObjectType(oldType) && isObjectType(newType)) {
    const oldProperties = oldSchema.properties && typeof oldSchema.properties === 'object' ? oldSchema.properties : {};
    const newProperties = newSchema.properties && typeof newSchema.properties === 'object' ? newSchema.properties : {};
    const oldRequired = requiredProperties(oldSchema);
    const newRequired = requiredProperties(newSchema);

    for (const [key, childOldSchema] of Object.entries<JsonSchema>(oldProperties)) {
      const childPath = path ? `${path}.${key}` : key;
      const childNewSchema = newProperties[key];

      if (!childNewSchema) {
        if (direction === 'backward') {
          const oldFieldRequired = oldRequired.has(key);
          if (oldFieldRequired) {
            return { compatible: false, reason: `${childPath} was removed` };
          }
        }

        continue;
      }

      const childComparison = compareObjects(childOldSchema, childNewSchema, direction, childPath);
      if (!childComparison.compatible) {
        return childComparison;
      }
    }

    for (const [key, childNewSchema] of Object.entries<JsonSchema>(newProperties)) {
      if (oldProperties[key]) {
        continue;
      }

      const childPath = path ? `${path}.${key}` : key;

      if (direction === 'backward') {
        const required = newRequired.has(key);
        if (required && !hasDefaultValue(childNewSchema)) {
          return { compatible: false, reason: `${childPath} was added as required without a default value` };
        }
      }

      if (direction === 'forward') {
        if (!hasDefaultValue(childNewSchema)) {
          return { compatible: false, reason: `${childPath} was added without a default value` };
        }
      }
    }

    for (const key of oldRequired) {
      if (!newProperties[key] && direction === 'backward') {
        return { compatible: false, reason: `${path ? `${path}.` : ''}${key} is required in the old schema but missing from the new schema` };
      }
    }

    return { compatible: true };
  }

  if (isArrayType(oldType) && isArrayType(newType)) {
    if (oldSchema.items && newSchema.items && typeof oldSchema.items === 'object' && typeof newSchema.items === 'object') {
      return compareObjects(oldSchema.items, newSchema.items, direction, `${path}[]`);
    }

    return { compatible: true };
  }

  const oldPrimary = oldType[0] ?? 'any';
  const newPrimary = newType[0] ?? 'any';

  if (!isTypeCompatible(oldPrimary, newPrimary, direction)) {
    return { compatible: false, reason: `${path || 'root'} type changed from ${oldPrimary} to ${newPrimary}` };
  }

  return { compatible: true };
}

export function isBackwardCompatible(oldSchema: JsonSchema, newSchema: JsonSchema): { compatible: boolean; reason?: string } {
  const normalizedOld = flattenSchema(oldSchema);
  const normalizedNew = flattenSchema(newSchema);

  void normalizedOld;
  void normalizedNew;

  return compareObjects(oldSchema, newSchema, 'backward');
}

export function isForwardCompatible(oldSchema: JsonSchema, newSchema: JsonSchema): { compatible: boolean; reason?: string } {
  return compareObjects(oldSchema, newSchema, 'forward');
}

export function isFullCompatible(oldSchema: JsonSchema, newSchema: JsonSchema): { compatible: boolean; reason?: string } {
  const backward = isBackwardCompatible(oldSchema, newSchema);

  if (!backward.compatible) {
    return backward;
  }

  const forward = isForwardCompatible(oldSchema, newSchema);
  if (!forward.compatible) {
    return forward;
  }

  return { compatible: true };
}

export function checkCompatibility(oldSchema: JsonSchema, newSchema: JsonSchema, mode: CompatibilityMode): { compatible: boolean; reason?: string } {
  if (mode === 'NONE') {
    return { compatible: true };
  }

  if (mode === 'BACKWARD') {
    return isBackwardCompatible(oldSchema, newSchema);
  }

  if (mode === 'FORWARD') {
    return isForwardCompatible(oldSchema, newSchema);
  }

  return isFullCompatible(oldSchema, newSchema);
}