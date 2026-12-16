"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
var env_config_1 = require("src/config/env.config");
var adapter_pg_1 = require("@prisma/adapter-pg");
var client_1 = require("generated/prisma/client");
var connectionString = env_config_1.envs.DATABASE_URL;
if (!connectionString) {
    throw new Error('DATABASE_URL no esta definida');
}
var adapter = new adapter_pg_1.PrismaPg({ connectionString: connectionString });
var prisma = new client_1.PrismaClient({ adapter: adapter });
var normalize = function (value) { return (value === null || value === void 0 ? void 0 : value.trim().toLowerCase()) || ''; };
function main() {
    return __awaiter(this, void 0, void 0, function () {
        var apply, advisors, users, linked, candidates, proposed;
        var _this = this;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    apply = process.argv.includes('--apply');
                    return [4 /*yield*/, prisma.aviClickAdvisor.findMany({
                            select: { advisorId: true, userId: true, legacyId: true, emails: true },
                        })];
                case 1:
                    advisors = _a.sent();
                    return [4 /*yield*/, prisma.user.findMany({
                            where: { status: 'ACTIVE' },
                            select: { userId: true, email: true },
                        })];
                case 2:
                    users = _a.sent();
                    linked = new Set(advisors.flatMap(function (a) { return (a.userId ? [a.userId] : []); }));
                    candidates = advisors
                        .filter(function (a) { return !a.userId; })
                        .map(function (a) { return ({
                        advisor: a,
                        matches: users.filter(function (u) {
                            return !!normalize(u.email) &&
                                a.emails.some(function (email) { return normalize(email) === normalize(u.email); });
                        }),
                    }); });
                    proposed = candidates.flatMap(function (_a) {
                        var advisor = _a.advisor, matches = _a.matches;
                        return matches.length === 1 &&
                            !linked.has(matches[0].userId) &&
                            candidates.filter(function (c) {
                                return c.matches.some(function (u) { return u.userId === matches[0].userId; });
                            }).length === 1
                            ? [
                                {
                                    advisorId: advisor.advisorId,
                                    userId: matches[0].userId,
                                    legacyId: advisor.legacyId,
                                },
                            ]
                            : [];
                    });
                    console.log(JSON.stringify({
                        mode: apply ? 'apply' : 'dry-run',
                        total: advisors.length,
                        alreadyLinked: linked.size,
                        proposed: proposed.map(function (_a) {
                            var legacyId = _a.legacyId, userId = _a.userId;
                            return ({
                                legacyId: legacyId,
                                userId: userId,
                            });
                        }),
                        unresolved: candidates.length - proposed.length,
                    }, null, 2));
                    if (!apply) return [3 /*break*/, 4];
                    return [4 /*yield*/, prisma.$transaction(function (tx) { return __awaiter(_this, void 0, void 0, function () {
                            var _i, proposed_1, _a, advisorId, userId, changed;
                            return __generator(this, function (_b) {
                                switch (_b.label) {
                                    case 0:
                                        _i = 0, proposed_1 = proposed;
                                        _b.label = 1;
                                    case 1:
                                        if (!(_i < proposed_1.length)) return [3 /*break*/, 4];
                                        _a = proposed_1[_i], advisorId = _a.advisorId, userId = _a.userId;
                                        return [4 /*yield*/, tx.aviClickAdvisor.updateMany({
                                                where: { advisorId: advisorId, userId: null },
                                                data: { userId: userId },
                                            })];
                                    case 2:
                                        changed = _b.sent();
                                        if (changed.count !== 1)
                                            throw new Error('El directorio cambió durante la conciliación; operación cancelada.');
                                        _b.label = 3;
                                    case 3:
                                        _i++;
                                        return [3 /*break*/, 1];
                                    case 4: return [2 /*return*/];
                                }
                            });
                        }); })];
                case 3:
                    _a.sent();
                    _a.label = 4;
                case 4: return [2 /*return*/];
            }
        });
    });
}
main()
    .catch(function (error) {
    console.error(error instanceof Error ? error.message : 'Error de conciliación');
    process.exitCode = 1;
})
    .finally(function () { return prisma.$disconnect(); });
