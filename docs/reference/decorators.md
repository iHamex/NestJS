# Decorator Reference

This page is a lookup, not a lesson. Every decorator listed here is imported from a specific package, and
the package column matters: a decorator from `@nestjs/microservices` does nothing in an HTTP-only
application.

For the explanation of what a decorator is, how metadata works and how to write your own, read
[Chapter 09](../nestjs/decorators.md) first. Use this page when you remember the name of a decorator but
not its package or arguments.

## How to read the tables

| Column | Meaning |
|---|---|
| **Decorator** | The name, with its arguments |
| **Applies to** | Class, method, property or parameter |
| **What it does** | The effect NestJS gives it |
| **Package** | Where to import it from |

The examples show the shape of a call, not a complete application.

## Core decorators: modules and providers

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@Module({...})` | Class | Declares imports, controllers, providers and exports | `@nestjs/common` |
| `@Global()` | Class | Makes a module's exports available everywhere | `@nestjs/common` |
| `@Injectable()` | Class | Marks a class as a provider NestJS may construct | `@nestjs/common` |
| `@Inject(token)` | Parameter or property | Chooses the provider token | `@nestjs/common` |
| `@Optional()` | Parameter or property | Allows the dependency to be absent | `@nestjs/common` |
| `@Self()` | Parameter or property | Looks only in the current module's injector | `@nestjs/common` |
| `@SkipSelf()` | Parameter or property | Skips the current injector and looks in a parent | `@nestjs/common` |
| `@Host()` | Parameter or property | Stops at the host module | `@nestjs/common` |

```ts title="src/reports/reports.module.ts (shape)"
@Global()
@Module({
  providers: [
    ReportsService,
    { provide: REPORTS_STORE, useClass: PrismaReportsStore },
  ],
  exports: [ReportsService],
})
export class ReportsModule {}
```

```ts title="src/reports/reports.service.ts (injection)"
@Injectable()
export class ReportsService {
  constructor(
    @Inject(REPORTS_STORE) private readonly store: ReportsStore,
    @Optional() @Inject(ANALYTICS) private readonly analytics?: Analytics,
  ) {}
}
```

| Need | Decorator |
|---|---|
| A class NestJS can inject | `@Injectable()` |
| A non-class token | `@Inject(SYMBOL)` |
| A dependency that may be missing | `@Optional()` |
| A provider from the current module only | `@Self()` |
| A provider from the parent module | `@SkipSelf()` |

## Core decorators: controllers and routes

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@Controller(path?)` | Class | Marks a class as an HTTP controller and sets a prefix | `@nestjs/common` |
| `@Get(path?)` | Method | Handles `GET` | `@nestjs/common` |
| `@Post(path?)` | Method | Handles `POST` | `@nestjs/common` |
| `@Put(path?)` | Method | Handles `PUT` | `@nestjs/common` |
| `@Patch(path?)` | Method | Handles `PATCH` | `@nestjs/common` |
| `@Delete(path?)` | Method | Handles `DELETE` | `@nestjs/common` |
| `@Options(path?)` | Method | Handles `OPTIONS` | `@nestjs/common` |
| `@Head(path?)` | Method | Handles `HEAD` | `@nestjs/common` |
| `@All(path?)` | Method | Handles every HTTP method at the path | `@nestjs/common` |
| `@Version(v)` | Class or method | Assigns a route to an API version | `@nestjs/common` |
| `@HttpCode(code)` | Method | Sets the success status code | `@nestjs/common` |
| `@Header(name, value)` | Method | Adds a response header | `@nestjs/common` |
| `@Redirect(url, code?)` | Method | Redirects the response | `@nestjs/common` |
| `@Render(view)` | Method | Renders an MVC template | `@nestjs/common` |
| `@Sse(path?)` | Method | Declares a Server-Sent Events route | `@nestjs/common` |

```ts title="src/reports/reports.controller.ts (route decorators)"
@Controller('reports')
@Version('1')
export class ReportsController {
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.reports.findOne(id);
  }

  @Post()
  @HttpCode(201)
  create(@Body() dto: CreateReportDto) {
    return this.reports.create(dto);
  }

  @Get('legacy')
  @Redirect('/reports', 308)
  legacy() {
    return undefined;
  }
}
```

`@Sse()` keeps the response open and expects an observable of `MessageEvent` objects:

```ts title="src/reports/reports.controller.ts (SSE)"
@Sse('events')
events(): Observable<MessageEvent> {
  return this.reports.stream().pipe(
    map((report) => ({ data: report, type: 'report' })),
  );
}
```

## Core decorators: reading the request

| Decorator | Applies to | What it gives you | Package |
|---|---|---|---|
| `@Req()` | Parameter | The framework request object | `@nestjs/common` |
| `@Res()` | Parameter | The framework response object | `@nestjs/common` |
| `@Body(key?)` | Parameter | The parsed body, or one property | `@nestjs/common` |
| `@Query(key?)` | Parameter | The query object, or one value | `@nestjs/common` |
| `@Param(key?)` | Parameter | Route parameters, or one value | `@nestjs/common` |
| `@Headers(name?)` | Parameter | All headers, or one value | `@nestjs/common` |
| `@Cookies(name?)` | Parameter | All cookies, or one cookie | `@nestjs/common` |
| `@SignedCookies(name?)` | Parameter | Verified signed cookies | `@nestjs/common` |
| `@Ip()` | Parameter | The client IP address | `@nestjs/common` |
| `@Session()` | Parameter | The session object | `@nestjs/common` |
| `@HostParam()` | Parameter | A host parameter from the route | `@nestjs/common` |
| `@UploadedFile()` | Parameter | One file from Multer | `@nestjs/common` |
| `@UploadedFiles()` | Parameter | Several uploaded files | `@nestjs/common` |
| `@Next()` | Parameter | The Express `next` function | `@nestjs/common` |
| `@RawBody()` | Parameter | The raw request body, when enabled | `@nestjs/common` |

```ts title="src/reports/reports.controller.ts (request values)"
@Get(':id')
findOne(
  @Param('id', ParseIntPipe) id: number,
  @Query('format') format: 'json' | 'csv' = 'json',
  @Headers('accept') accept?: string,
  @Ip() ip: string,
) {
  return { id, format, accept, ip };
}
```

`@Body('title')` returns one property. `@Body()` returns the whole parsed body. A value read with
`@Query()` is always a string unless a pipe converts it; a `@Query()` object is typed as
`Record<string, string | string[]>` unless you parse it.

`@Body()`, `@Query()`, `@Param()` and `@RawBody()` also accept an options object with `schema` and
`pipes` properties, so a Standard Schema such as Zod can validate the value without a separate pipe.

```ts title="src/orders/orders.controller.ts (schema option)"
@Post()
create(@Body({ schema: createOrderSchema }) dto: CreateOrderInput) {
  return this.orders.create(dto);
}
```

| Goal | Use |
|---|---|
| One route parameter, converted to a number | `@Param('id', ParseIntPipe)` |
| The whole body validated | `@Body() dto: CreateDto` with a global `ValidationPipe` |
| One body field | `@Body('email')` |
| A file upload | `@UploadedFiles()` with `FileFieldsInterceptor` |
| The raw bytes for a signature | `@RawBody()` or `RawBodyRequest` |
| The authenticated user | A custom `@CurrentUser()` decorator |
| A request id | A custom `@RequestId()` decorator |

`@Res()` without `{ passthrough: true }` takes over the response, and NestJS will not send the return
value. Prefer returning a value and using `@Header()` unless you need streams or cookies.

## Core decorators: cross-cutting behaviour

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@UseGuards(...)` | Class or method | Runs guards before the handler | `@nestjs/common` |
| `@UseInterceptors(...)` | Class or method | Wraps the handler | `@nestjs/common` |
| `@UsePipes(...)` | Class or method | Transforms or validates arguments | `@nestjs/common` |
| `@UseFilters(...)` | Class or method | Handles thrown exceptions | `@nestjs/common` |
| `@Catch(...exceptions)` | Class | Marks a class as an exception filter | `@nestjs/common` |
| `@SetMetadata(key, value)` | Class or method | Stores a value for `Reflector` | `@nestjs/common` |

```ts title="src/reports/reports.controller.ts (attached behaviour)"
@Controller('reports')
@UseGuards(JwtGuard)
@UseInterceptors(LoggingInterceptor)
@UseFilters(ReportExceptionFilter)
export class ReportsController {
  @Get('admin')
  @Roles('admin')
  @UseGuards(RolesGuard)
  adminReport() {
    return this.reports.adminSummary();
  }
}
```

The order in which guards, interceptors, pipes and filters run is covered in
[Chapter 11](../nestjs/lifecycle.md). The decorator only attaches the class; NestJS decides when to call it.

## Custom decorator helpers

| Helper | Returns | Use it for |
|---|---|---|
| `createParamDecorator(factory)` | A parameter decorator | A named request value such as `@CurrentUser()` |
| `SetMetadata(key, value)` | A class or method decorator | A rule read by a guard or interceptor |
| `applyDecorators(...)` | A combined decorator | A named policy made of several decorators |
| `Reflector.get(key, target)` | One metadata value | Reading a single target |
| `Reflector.getAllAndOverride(key, targets)` | The first defined value | Method overriding class |
| `Reflector.getAllAndMerge(key, targets)` | Merged values | Combining lists from several targets |

```ts title="src/auth/current-user.decorator.ts"
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const request = context.switchToHttp().getRequest<Request>();

    if (!request.user) {
      throw new UnauthorizedException('No authenticated user.');
    }

    return request.user;
  },
);
```

```ts title="src/auth/admin-only.decorator.ts"
export function AdminOnly() {
  return applyDecorators(Roles('admin'), UseGuards(RolesGuard));
}
```

| You want | Use |
|---|---|
| A typed request value | `createParamDecorator` |
| A rule that a guard reads | `SetMetadata` plus `Reflector` |
| Several decorators under one name | `applyDecorators` |
| A value that changes per request | A guard or interceptor, not a decorator |

## Microservice decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@MessagePattern(pattern)` | Method | Handles a request and returns a reply | `@nestjs/microservices` |
| `@EventPattern(pattern)` | Method | Handles a fire-and-forget event | `@nestjs/microservices` |
| `@Payload()` | Parameter | The message data | `@nestjs/microservices` |
| `@Ctx()` | Parameter | The transport context | `@nestjs/microservices` |
| `@GrpcMethod(service?, method?)` | Method | Handles a unary gRPC call | `@nestjs/microservices` |
| `@GrpcStreamMethod(service?, method?)` | Method | Handles a server-streaming gRPC call | `@nestjs/microservices` |
| `@GrpcCall(service?, method?)` | Method | Handles a client-streaming gRPC call | `@nestjs/microservices` |
| `@GrpcStreamCall(service?, method?)` | Method | Handles a bidirectional gRPC stream | `@nestjs/microservices` |

```ts title="src/orders/orders.consumer.ts"
@Controller()
export class OrdersConsumer {
  @MessagePattern({ cmd: 'get_order' })
  findOne(@Payload() data: { id: number }) {
    return this.orders.findOne(data.id);
  }

  @EventPattern('order.placed')
  async placed(@Payload() data: { id: number }) {
    await this.orders.markPlaced(data.id);
  }
}
```

`@MessagePattern` returns a value to the caller. `@EventPattern` has no reply channel, so a thrown error
does not reach the publisher. The transport is configured in `main.ts` or a module, not by the decorator.

## WebSocket decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@WebSocketGateway(options?)` | Class | Marks a class as a WebSocket gateway | `@nestjs/websockets` |
| `@SubscribeMessage(event)` | Method | Handles a named client event | `@nestjs/websockets` |
| `@MessageBody()` | Parameter | The event payload | `@nestjs/websockets` |
| `@ConnectedSocket()` | Parameter | The socket that sent the event | `@nestjs/websockets` |
| `@WebSocketServer()` | Property | The server instance, for broadcasting | `@nestjs/websockets` |

```ts title="src/chat/chat.gateway.ts"
@WebSocketGateway({ cors: { origin: process.env.APP_ORIGIN } })
export class ChatGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('message')
  handle(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { room: string; text: string },
  ) {
    this.server.to(body.room).emit('message', {
      from: client.id,
      text: body.text,
    });
  }
}
```

`@WebSocketServer()` is a property decorator on the gateway, not on a constructor parameter. The server
type depends on the adapter: Socket.IO uses `Server` from `socket.io`, while `ws` uses `WebSocketServer`.

## CQRS decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@CommandHandler(Command)` | Class | Registers the handler for one command | `@nestjs/cqrs` |
| `@QueryHandler(Query)` | Class | Registers the handler for one query | `@nestjs/cqrs` |
| `@EventsHandler(Event)` | Class | Registers a handler for one event | `@nestjs/cqrs` |
| `@Saga()` | Method | Marks a method that maps events to commands | `@nestjs/cqrs` |

```ts title="src/orders/cancel-order.handler.ts"
@CommandHandler(CancelOrderCommand)
export class CancelOrderHandler implements ICommandHandler<CancelOrderCommand> {
  constructor(private readonly orders: OrdersService) {}

  execute(command: CancelOrderCommand) {
    return this.orders.cancel(command.orderId, command.reason);
  }
}
```

```ts title="src/checkout/checkout.saga.ts"
@Injectable()
export class CheckoutSaga {
  @Saga()
  orderPlaced = (events$: Observable<unknown>) =>
    events$.pipe(
      ofType(OrderPlacedEvent),
      mergeMap((event) => this.commandBus.execute(new ReserveStockCommand(event.orderId))),
    );
}
```

A `@Saga()` method receives the event stream and returns a stream of commands. It runs inside the
application, not as a separate process, unless you deploy the handlers separately.

## Queue, schedule and limit decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@Processor(name)` | Class | Marks a class as a BullMQ worker for a queue | `@nestjs/bullmq` |
| `@OnWorkerEvent(event)` | Method | Listens for `completed`, `failed`, `progress` and similar events | `@nestjs/bullmq` |
| `@InjectQueue(name)` | Parameter or property | Injects a queue instance | `@nestjs/bullmq` |
| `@Cron(expression)` | Method | Runs on a cron schedule | `@nestjs/schedule` |
| `@Interval(ms)` | Method | Runs every N milliseconds | `@nestjs/schedule` |
| `@Timeout(ms)` | Method | Runs once after N milliseconds | `@nestjs/schedule` |
| `@Throttle(options)` | Class or method | Sets a stricter rate limit for a route | `@nestjs/throttler` |
| `@SkipThrottle()` | Class or method | Excludes a route from rate limiting | `@nestjs/throttler` |

```ts title="src/emails/emails.processor.ts"
@Processor('emails')
export class EmailsProcessor extends WorkerHost {
  async process(job: Job<{ userId: number }>) {
    await this.mailer.send(job.data.userId, 'welcome');
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job, error: Error) {
    this.logger.error({ jobId: job.id, error });
  }
}
```

```ts title="src/reports/reports.scheduler.ts"
@Injectable()
export class ReportsScheduler {
  @Cron('0 3 * * *', { timeZone: 'UTC' })
  async nightly() {
    await this.reports.rebuildDaily();
  }

  @Interval(60_000)
  async heartbeat() {
    await this.redis.set('reports:heartbeat', Date.now(), 'EX', 120);
  }
}
```

A `@Cron()` method runs on every replica unless you add a distributed lock or enable a single scheduler.
[Chapter 30](../infrastructure/redis-caching.md) and [Chapter 48](../advanced/reliability.md) cover the lock options.

## Swagger decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@ApiTags(...tags)` | Class or method | Groups operations in the UI | `@nestjs/swagger` |
| `@ApiOperation({...})` | Method | Sets a summary and description | `@nestjs/swagger` |
| `@ApiResponse({...})` | Method | Documents a status and schema | `@nestjs/swagger` |
| `@ApiProperty({...})` | Property | Documents a DTO field | `@nestjs/swagger` |
| `@ApiPropertyOptional({...})` | Property | Documents an optional field | `@nestjs/swagger` |
| `@ApiBearerAuth(name?)` | Class or method | Declares a bearer token requirement | `@nestjs/swagger` |
| `@ApiExcludeEndpoint()` | Method | Hides a route from the document | `@nestjs/swagger` |
| `@ApiHideProperty()` | Property | Hides a property from the schema | `@nestjs/swagger` |

```ts title="src/reports/reports.controller.ts (Swagger)"
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  @Get(':id')
  @ApiOperation({ summary: 'Read one report' })
  @ApiResponse({ status: 200, description: 'The report' })
  @ApiResponse({ status: 404, description: 'Not found' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.reports.findOne(id);
  }
}
```

The Swagger CLI plugin can generate most `@ApiProperty` metadata from types, so you do not need to
annotate every field by hand. [Chapter 19](../nestjs/swagger.md) covers the plugin and the document options.

## Validation and transformation decorators

These come from `class-validator` and `class-transformer`, not NestJS. They work only when a
`ValidationPipe` runs.

| Decorator | Applies to | What it checks | Package |
|---|---|---|---|
| `@IsString()` | Property | The value is a string | `class-validator` |
| `@IsInt()` | Property | The value is an integer | `class-validator` |
| `@Min(n)` / `@Max(n)` | Property | Numeric bounds | `class-validator` |
| `@Length(min, max)` | Property | String length | `class-validator` |
| `@IsEmail()` | Property | Email format | `class-validator` |
| `@IsUUID()` | Property | UUID format | `class-validator` |
| `@IsIn(values)` | Property | One of a fixed list | `class-validator` |
| `@IsEnum(Enum)` | Property | A member of an enum | `class-validator` |
| `@IsOptional()` | Property | Skips other checks when absent | `class-validator` |
| `@ValidateNested()` | Property | Validates a nested object | `class-validator` |
| `@Type(() => Dto)` | Property | Converts to a class before validation | `class-transformer` |
| `@Transform(fn)` | Property | Converts a value | `class-transformer` |
| `@Expose()` | Property | Includes a field in serialisation | `class-transformer` |
| `@Exclude()` | Property | Removes a field from serialisation | `class-transformer` |

```ts title="src/reports/create-report.dto.ts"
export class CreateReportDto {
  @IsString()
  @Length(3, 120)
  title!: string;

  @IsOptional()
  @IsEmail()
  reviewerEmail?: string;

  @ValidateNested({ each: true })
  @Type(() => ReportSectionDto)
  sections!: ReportSectionDto[];
}
```

A validation decorator is metadata; the pipe reads it. Adding `@IsEmail()` without a global
`ValidationPipe` changes nothing at runtime.

## TypeORM and repository decorators

| Decorator | Applies to | What it does | Package |
|---|---|---|---|
| `@InjectRepository(Entity)` | Parameter | Injects a repository for one entity | `@nestjs/typeorm` |
| `@InjectDataSource()` | Parameter | Injects the data source | `@nestjs/typeorm` |
| `@InjectEntityManager()` | Parameter | Injects the entity manager | `@nestjs/typeorm` |

```ts title="src/reports/reports.service.ts (TypeORM)"
@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(Report)
    private readonly reports: Repository<Report>,
  ) {}
}
```

Prisma has no NestJS decorators. Inject `PrismaService` as a normal provider.

## Which mechanism do I need?

| Problem | Mechanism |
|---|---|
| A value from the request | Parameter decorator or `createParamDecorator` |
| A rule that a guard enforces | `SetMetadata` plus `Reflector` |
| Several decorators applied together | `applyDecorators` |
| Code before and after every handler | Interceptor |
| Reject a request before the handler | Guard |
| Convert or validate one argument | Pipe |
| Turn an exception into a response | Exception filter |
| A method on a schedule | `@Cron()` |
| A background job | Queue processor |
| A route hidden from the docs | `@ApiExcludeEndpoint()` |

## Common mistakes

| Mistake | Result | Fix |
|---|---|---|
| Importing `@MessagePattern` from `@nestjs/common` | It does not exist there | Import from `@nestjs/microservices` |
| `@Roles` without parentheses | The factory is used as the decorator | `@Roles('admin')` |
| `@Body()` without a validation pipe | Invalid data reaches the handler | Enable `ValidationPipe` |
| `@Res()` and a returned value | The response is never sent | Use `passthrough: true` |
| `@Cron()` on every replica | The job runs N times | A distributed lock or one scheduler |
| `@Sse()` on a route with a normal JSON return | The client never receives events | Return an observable of `MessageEvent` |
| `@UploadedFile()` without a Multer interceptor | The parameter is `undefined` | Add `FileInterceptor` |
| `@ApiProperty()` without the Swagger module | No document is generated | Enable Swagger in `main.ts` |
| `@InjectQueue()` without `BullModule.registerQueue` | NestJS cannot resolve the queue | Register the queue in the module |
| A decorator doing work at import time | Side effects during tests and startup | Store metadata and act later |

## Related pages

- Decorators explained: [Decorators](../nestjs/decorators.md)
- Request lifecycle and order: [Request Lifecycle](../nestjs/lifecycle.md)
- Validation: [Validation](../nestjs/validation.md)
- Guards: [Guards](../nestjs/guards.md)
- Interceptors: [Interceptors](../nestjs/interceptors.md)
- Package list: [Package Reference](packages.md)
- Commands: [CLI Reference](cli.md)
