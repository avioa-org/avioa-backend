export const API_KEY_PREFIX = 'avk_live_';
export const API_KEY_CACHE_TTL_SECONDS = 60;

export enum ExternalModule {
  FLIGHT_BLOCKINGS = 'FLIGHT_BLOCKINGS',
}

export const FLIGHT_BLOCKINGS_OPERATIONS = {
  READ: 'read',
  READ_COMERCIAL: 'read_comercial',
  VIEW_ZERO_AVAILABILITY: 'view_zero_availability',
  SAVE_BLOCK: 'save_block',
  IMPORT_BLOCKS: 'import_blocks',
  IMPORT_EXCEL: 'import_excel',
  DELETE_BLOCK: 'delete_block',
  UPDATE_NOTES: 'update_notes',
  ADJUST_DRIVE_INVENTORY: 'adjust_drive_inventory',
  COMPLETE_OR_REOPEN: 'complete_or_reopen',
  ADD_MANUAL_RESERVATION: 'add_manual_reservation',
  DELETE_MANUAL_RESERVATION: 'delete_manual_reservation',
  DELETE_RESERVATIONS: 'delete_reservations',
  LINK_RESERVATION: 'link_reservation',
  SPLIT_RESERVATION: 'split_reservation',
  REVIEW_RESERVATION: 'review_reservation',
  UPLOAD_FILE: 'upload_file',
  DOWNLOAD_FILE: 'download_file',
} as const;

export const EXTERNAL_OPERATIONS_CATALOG: Record<
  string,
  { description: string; operations: { key: string; description: string }[] }
> = {
  [ExternalModule.FLIGHT_BLOCKINGS]: {
    description: 'Gestión de bloqueos de vuelos, cupos, reservas y archivos',
    operations: [
      {
        key: '*',
        description: 'Acceso total a todas las operaciones del módulo',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.READ,
        description: 'Consultar el tablero completo con información interna',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.READ_COMERCIAL,
        description: 'Consultar datos comerciales de vuelos, precios y cupos',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.VIEW_ZERO_AVAILABILITY,
        description: 'Ver bloqueos con disponibilidad en cero',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.SAVE_BLOCK,
        description: 'Crear o actualizar bloqueos',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.IMPORT_BLOCKS,
        description: 'Importar bloqueos en lote (JSON)',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.IMPORT_EXCEL,
        description: 'Importar bloqueos desde archivo Excel',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.DELETE_BLOCK,
        description: 'Eliminar bloqueos',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.UPDATE_NOTES,
        description: 'Actualizar notas de un bloqueo',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.ADJUST_DRIVE_INVENTORY,
        description: 'Ajustar inventario de Drive',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.COMPLETE_OR_REOPEN,
        description: 'Completar o reabrir pagos/nombres',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.ADD_MANUAL_RESERVATION,
        description: 'Agregar reserva manual',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.DELETE_MANUAL_RESERVATION,
        description: 'Eliminar reserva manual',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.DELETE_RESERVATIONS,
        description: 'Eliminar reservas',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.LINK_RESERVATION,
        description: 'Vincular reserva a bloqueo',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.SPLIT_RESERVATION,
        description: 'Dividir reserva (splits)',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.REVIEW_RESERVATION,
        description: 'Marcar reserva como revisada',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.UPLOAD_FILE,
        description: 'Subir archivos adjuntos de bloqueo',
      },
      {
        key: FLIGHT_BLOCKINGS_OPERATIONS.DOWNLOAD_FILE,
        description: 'Descargar archivos adjuntos de bloqueo',
      },
    ],
  },
};

export interface ExternalAgentContext {
  agentId: string;
  agentName: string;
  apiKeyId: string;
  keyPrefix: string;
  rateLimitPerMin: number;
  permissions: Record<string, string[]>;
}
