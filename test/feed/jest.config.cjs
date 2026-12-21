module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/feed/**/*.spec.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          resolveJsonModule: true,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          target: 'ES2023',
          module: 'commonjs',
          moduleResolution: 'node',
          isolatedModules: false,
          esModuleInterop: true,
        },
        diagnostics: true,
      },
    ],
  },
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    '^src/(.*)$': '<rootDir>/src/$1',
    '^generated/(.*)$': '<rootDir>/generated/$1',
  },
  maxWorkers: 1,
  testTimeout: 30000,
};
