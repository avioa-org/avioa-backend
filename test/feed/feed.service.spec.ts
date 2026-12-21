import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { FeedService } from 'src/modules/feed/feed.service';
import { CreatePostDto } from 'src/modules/feed/dto/create-post.dto';

const AUTHOR = {
  userId: '11111111-1111-4111-8111-111111111111',
  name: 'Autor',
  avatarUrl: null,
  role: 'ADMIN',
};

const USER_A = {
  userId: '22222222-2222-4222-8222-222222222222',
  name: 'Alice',
  avatarUrl: null,
  role: 'USER',
};

const USER_B = {
  userId: '33333333-3333-4333-8333-333333333333',
  name: 'Bob',
  avatarUrl: null,
  role: 'USER',
};

const CURRENT_USER = {
  userId: AUTHOR.userId,
  role: 'ADMIN',
} as any;

function createServiceMocks() {
  const tx = {
    feedAttachment: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    feedPostRecognizedUser: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    feedPost: {
      update: jest.fn(),
    },
  };

  const prisma = {
    user: {
      findMany: jest.fn(),
    },
    feedPost: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    feedAttachment: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    $transaction: jest.fn((cb: (trx: typeof tx) => unknown) => cb(tx)),
  };

  const feedGateway = {
    emitNewPost: jest.fn(),
    emitPostUpdated: jest.fn(),
  };

  const storageService = {
    getPresignedDownloadUrls: jest.fn().mockResolvedValue({}),
    deleteFile: jest.fn(),
  };

  const service = new FeedService(
    prisma as any,
    feedGateway as any,
    storageService as any,
  );

  return { service, prisma, tx, feedGateway, storageService };
}

describe('FeedService (multi-user recognition)', () => {
  it('creates a single RECOGNITION post with multiple recognizedUserIds', async () => {
    const { service, prisma, feedGateway } = createServiceMocks();
    prisma.user.findMany.mockResolvedValue([
      { userId: USER_A.userId },
      { userId: USER_B.userId },
    ]);
    prisma.feedPost.create.mockResolvedValue({
      feedPostId: 'post-1',
      type: 'RECOGNITION',
      content: 'Gran trabajo equipo',
      pinned: false,
      author: AUTHOR,
      recognizedUserId: USER_A.userId,
      recognizedUser: USER_A,
      recognizedUsers: [{ user: USER_A }, { user: USER_B }],
      attachments: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.create(
      {
        type: 'RECOGNITION',
        content: 'Gran trabajo equipo',
        recognizedUserIds: [USER_A.userId, USER_B.userId],
      },
      CURRENT_USER,
    );

    expect(prisma.feedPost.create).toHaveBeenCalledTimes(1);
    expect(prisma.feedPost.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recognizedUserId: USER_A.userId,
          recognizedUsers: {
            create: [{ userId: USER_A.userId }, { userId: USER_B.userId }],
          },
        }),
      }),
    );
    expect(result.recognizedUser).toEqual(USER_A);
    expect(result.recognizedUsers).toEqual([USER_A, USER_B]);
    expect(feedGateway.emitNewPost).toHaveBeenCalledWith(
      result,
      CURRENT_USER.userId,
    );
  });

  it('supports legacy single recognizedUserId and populates recognizedUsers', async () => {
    const { service, prisma } = createServiceMocks();
    prisma.user.findMany.mockResolvedValue([{ userId: USER_A.userId }]);
    prisma.feedPost.create.mockResolvedValue({
      feedPostId: 'post-2',
      type: 'RECOGNITION',
      content: 'Felicitaciones',
      pinned: false,
      author: AUTHOR,
      recognizedUserId: USER_A.userId,
      recognizedUser: USER_A,
      recognizedUsers: [{ user: USER_A }],
      attachments: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.create(
      {
        type: 'RECOGNITION',
        content: 'Felicitaciones',
        recognizedUserId: USER_A.userId,
      },
      CURRENT_USER,
    );

    expect(prisma.feedPost.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recognizedUserId: USER_A.userId,
          recognizedUsers: {
            create: [{ userId: USER_A.userId }],
          },
        }),
      }),
    );
    expect(result.recognizedUsers).toEqual([USER_A]);
  });

  it('deduplicates recognizedUserId and recognizedUserIds keeping recognizedUserId first', async () => {
    const { service, prisma } = createServiceMocks();
    prisma.user.findMany.mockResolvedValue([
      { userId: USER_A.userId },
      { userId: USER_B.userId },
    ]);
    prisma.feedPost.create.mockResolvedValue({
      feedPostId: 'post-3',
      type: 'RECOGNITION',
      content: 'Buen trabajo',
      pinned: false,
      author: AUTHOR,
      recognizedUserId: USER_A.userId,
      recognizedUser: USER_A,
      recognizedUsers: [{ user: USER_A }, { user: USER_B }],
      attachments: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.create(
      {
        type: 'RECOGNITION',
        content: 'Buen trabajo',
        recognizedUserId: USER_A.userId,
        recognizedUserIds: [USER_B.userId, USER_A.userId],
      },
      CURRENT_USER,
    );

    expect(prisma.feedPost.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recognizedUserId: USER_A.userId,
          recognizedUsers: {
            create: [{ userId: USER_A.userId }, { userId: USER_B.userId }],
          },
        }),
      }),
    );
  });

  it('rejects RECOGNITION without any recognized user', async () => {
    const { service, prisma } = createServiceMocks();

    await expect(
      service.create(
        {
          type: 'RECOGNITION',
          content: 'Sin usuario',
          recognizedUserIds: [],
        },
        CURRENT_USER,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.feedPost.create).not.toHaveBeenCalled();
  });

  it('rejects RECOGNITION when a recognized user does not exist', async () => {
    const { service, prisma } = createServiceMocks();
    prisma.user.findMany.mockResolvedValue([{ userId: USER_A.userId }]);

    await expect(
      service.create(
        {
          type: 'RECOGNITION',
          content: 'Falta usuario',
          recognizedUserIds: [USER_A.userId, USER_B.userId],
        },
        CURRENT_USER,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(prisma.feedPost.create).not.toHaveBeenCalled();
  });

  it('replaces recognizedUsers inside transaction on update', async () => {
    const { service, prisma, tx, feedGateway } = createServiceMocks();
    prisma.feedPost.findFirst.mockResolvedValue({
      feedPostId: 'post-1',
      authorId: AUTHOR.userId,
      type: 'RECOGNITION',
    });
    prisma.user.findMany.mockResolvedValue([{ userId: USER_B.userId }]);
    tx.feedPost.update.mockResolvedValue({
      feedPostId: 'post-1',
      type: 'RECOGNITION',
      content: 'Actualizado',
      pinned: false,
      author: AUTHOR,
      recognizedUserId: USER_B.userId,
      recognizedUser: USER_B,
      recognizedUsers: [{ user: USER_B }],
      attachments: [],
      reactions: [],
      comments: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await service.update(
      'post-1',
      { content: 'Actualizado', recognizedUserIds: [USER_B.userId] },
      CURRENT_USER,
    );

    expect(tx.feedPostRecognizedUser.deleteMany).toHaveBeenCalledWith({
      where: { postId: 'post-1' },
    });
    expect(tx.feedPostRecognizedUser.createMany).toHaveBeenCalledWith({
      data: [{ postId: 'post-1', userId: USER_B.userId }],
    });
    expect(tx.feedPost.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          recognizedUserId: USER_B.userId,
        }),
      }),
    );
    expect(result.recognizedUsers).toEqual([USER_B]);
    expect(feedGateway.emitPostUpdated).toHaveBeenCalledWith(result);
  });

  it('keeps existing recognizedUsers when update omits recognizedUser fields', async () => {
    const { service, prisma, tx } = createServiceMocks();
    prisma.feedPost.findFirst.mockResolvedValue({
      feedPostId: 'post-1',
      authorId: AUTHOR.userId,
      type: 'RECOGNITION',
    });
    tx.feedPost.update.mockResolvedValue({
      feedPostId: 'post-1',
      type: 'RECOGNITION',
      content: 'Solo texto',
      pinned: false,
      author: AUTHOR,
      recognizedUserId: USER_A.userId,
      recognizedUser: USER_A,
      recognizedUsers: [{ user: USER_A }, { user: USER_B }],
      attachments: [],
      reactions: [],
      comments: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await service.update('post-1', { content: 'Solo texto' }, CURRENT_USER);

    expect(tx.feedPostRecognizedUser.deleteMany).not.toHaveBeenCalled();
    expect(tx.feedPostRecognizedUser.createMany).not.toHaveBeenCalled();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('falls back to recognizedUser when mapping a legacy post without recognizedUsers', async () => {
    const { service } = createServiceMocks();
    const mapped = await service['mapPost'](
      {
        feedPostId: 'birthday-1',
        type: 'BIRTHDAY',
        content: 'Feliz cumple',
        pinned: false,
        author: AUTHOR,
        recognizedUser: USER_A,
        attachments: [],
        reactions: [],
        comments: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      AUTHOR.userId,
    );

    expect(mapped.recognizedUser).toEqual(USER_A);
    expect(mapped.recognizedUsers).toEqual([USER_A]);
  });

  it('validates recognizedUserIds in CreatePostDto', async () => {
    const valid = plainToInstance(CreatePostDto, {
      type: 'RECOGNITION',
      content: 'Equipo',
      recognizedUserIds: [USER_A.userId, USER_B.userId],
    });
    expect(await validate(valid)).toHaveLength(0);

    const invalidUuid = plainToInstance(CreatePostDto, {
      type: 'RECOGNITION',
      content: 'Equipo',
      recognizedUserIds: ['not-a-uuid'],
    });
    expect((await validate(invalidUuid)).length).toBeGreaterThan(0);

    const duplicate = plainToInstance(CreatePostDto, {
      type: 'RECOGNITION',
      content: 'Equipo',
      recognizedUserIds: [USER_A.userId, USER_A.userId],
    });
    expect((await validate(duplicate)).length).toBeGreaterThan(0);
  });
});
