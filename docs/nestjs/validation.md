# Validation

A request body is untrusted text that has been parsed into an object. A TypeScript type describes
what the object should look like, but the type disappears when the code runs. A client can send
`{}`, `{ "email": 42 }` or an extra field that changes the meaning of the request.

**Validation** checks the runtime values. **Transformation** converts plain input, such as the text
`"2"` from a query string, into the type the handler expects. NestJS handles both through a
`ValidationPipe`, with two packages doing the detailed work:

- `class-validator` checks values with decorators such as `@IsEmail()`.
- `class-transformer` creates class instances and converts values with `@Type()` and `@Transform()`.

This chapter builds a create-user request, an update request, a nested order request and a safe
response. It explains every option that beginners commonly copy without understanding.

## What you will learn

- Why a TypeScript type is not runtime validation
- What a DTO is and why it is a class, not an interface
- How to install and enable `class-validator` and `class-transformer`
- How `ValidationPipe` turns a plain object into a checked DTO
- How to validate strings, numbers, dates, enums, arrays and nested objects
- How to transform query strings and request fields
- How to hide password fields in responses
- How to write a custom validator
- How to test a DTO without starting the HTTP server

## The words in this chapter

The table answers one question: what does each word mean in the validation code below? Read the
sections after it for the examples.

| Word | Plain-English meaning |
|---|---|
| **DTO** | Data transfer object: a class that describes the shape of data crossing a boundary. |
| **Validation** | Checking whether a value meets rules, such as "this must be an email address". |
| **Transformation** | Changing a value into another shape or type, such as `"2"` into `2`. |
| **Pipe** | NestJS code that transforms or validates a value before the handler receives it. |
| **Decorator** | A function that attaches metadata to a class or property. |
| **Whitelist** | A list of allowed properties. Unknown properties are removed or rejected. |
| **Plain object** | An object created from JSON, with no class methods or metadata. |
| **Class instance** | An object created from a class, so it has that class's methods and metadata. |
| **Nested DTO** | A DTO used as the type of a field inside another DTO. |
| **Serialization** | Turning an object into the data sent in a response, usually JSON. |
| **Custom validator** | Your own validation rule when the built-in decorators are not enough. |
| **Metadata** | Extra information attached to code, which the validation library reads at runtime. |

A DTO is not a database entity. It describes one boundary, such as "the body of a create-user
request". The database entity describes storage. Keeping them separate prevents a client from
setting fields such as `id`, `role` or `passwordHash` by accident.

## Feature map

| Area | What this chapter covers |
|---|---|
| Why | A TypeScript type disappears at runtime |
| DTOs | `class-validator` decorators on a class |
| Registration | The global pipe and its options |
| Nested data | Nested objects, arrays and `each` |
| Transform | Query string coercion and implicit conversion |
| Output | Serialization and `@Exclude` |
| Custom rules | Custom validators and conditional validation |
| Testing | DTO tests and rejected requests end to end |

## Why a TypeScript type is not validation

Consider this function:

```ts title="src/users/create-user.ts"
type CreateUser = {
  email: string;
};

function createUser(body: CreateUser) {
  return body.email.toLowerCase();
}

const body = JSON.parse('{}') as CreateUser;
createUser(body);
```

The type annotation says `body.email` is a string. At runtime the parsed object has no `email`, so
`body.email.toLowerCase()` throws `TypeError: Cannot read properties of undefined`. TypeScript cannot
protect you because the value came from outside the program.

The `as CreateUser` assertion is also a promise you make to the compiler, not a check. It silences
the warning without proving anything. A DTO with runtime decorators is the check.

## A first DTO

Install the two packages in the NestJS project:

```bash
npm install class-validator@0.14 class-transformer@0.5
```

`class-validator` supplies the validation decorators. `class-transformer` converts plain objects into
class instances and applies transformation rules. NestJS's `ValidationPipe` connects them.

Create the DTO:

```ts title="src/users/dto/create-user.dto.ts"
import { IsEmail, IsString, MinLength } from 'class-validator';

export class CreateUserDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}
```

- `export class` is required. An interface disappears at runtime, so its decorators cannot be read.
- `@IsString()` checks that the value is a string.
- `@MinLength(2)` checks the string length after the type check.
- `@IsEmail()` checks the email format.
- `@MinLength(8)` applies to the password string.
- The `!` after each field is the definite assignment assertion from [Chapter 05](../typescript/from-zero.md). It tells TypeScript
  that validation or construction will assign the field. It is not a runtime check.

Decorator order is mostly a matter of clear reading. Both decorators run; a failed rule contributes an
error message. Use the message option when the default wording is too technical:

```ts title="src/users/dto/create-user.dto.ts (message example)"
@IsEmail({}, { message: 'Enter a valid email address' })
email!: string;
```

The first argument configures the validator. The second argument configures the error. `@IsEmail()`
takes no options, so the first argument is an empty object. Some decorators, such as `@MinLength()`,
take their rule value first and the options second.

## Enable the global validation pipe

A DTO does nothing until a pipe reads it. Register `ValidationPipe` in `main.ts`:

```ts title="src/main.ts"
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: false,
      },
    }),
  );

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap();
```

The options answer four different questions:

| Option | Question it answers | Effect |
|---|---|---|
| `whitelist` | Should unknown properties be kept? | Removes properties that have no validation decorator. |
| `forbidNonWhitelisted` | Should unknown properties be an error? | Returns `400` instead of silently removing them. |
| `transform` | Should the pipe return a class instance? | Converts the plain object and applies `@Type` and `@Transform`. |
| `enableImplicitConversion` | Should types be guessed from the DTO? | Converts values based on TypeScript types, which can surprise you. |

`whitelist: true` is a good default for request DTOs. It prevents a client from adding a field such as
`role: "admin"` and having it survive into a service that passes the object to a database.
`forbidNonWhitelisted: true` is stricter: the request fails instead of being cleaned. Choose based on
your API contract. A public API often prefers a clear `400`; an internal API may tolerate extra
fields.

`enableImplicitConversion` is useful in small examples but can convert an empty string to `0` or turn
an unexpected value into a number. Prefer explicit `@Type(() => Number)` on query DTOs. Explicit
rules are easier to read and safer when the input format changes.

## Use the DTO in a controller

```ts title="src/users/users.controller.ts"
import { Body, Controller, Post } from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UsersService } from './users.service';

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  create(@Body() body: CreateUserDto) {
    return this.users.create(body);
  }
}
```

The pipe reads the `CreateUserDto` metadata, validates the body and, because `transform: true`, passes a
`CreateUserDto` instance to `create`. If validation fails, the handler never runs.

A typical error response looks like this:

```json
{
  "message": [
    "email must be an email",
    "password must be longer than or equal to 8 characters"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

The `message` field can contain one string or an array of strings, depending on the errors and the
NestJS version. Clients should handle both. The order of messages is not a contract; do not depend on
which invalid field appears first.

## The decorators you will use most

The table is a map, not a replacement for the examples below. It answers one question: which validator
matches this value?

| Value | Useful decorators | Example |
|---|---|---|
| Text | `@IsString`, `@MinLength`, `@MaxLength`, `@Matches` | `@MinLength(2) name: string` |
| Email | `@IsEmail` | `@IsEmail() email: string` |
| Number | `@IsInt`, `@Min`, `@Max` | `@IsInt() @Min(1) page: number` |
| Boolean | `@IsBoolean` | `@IsBoolean() active: boolean` |
| Date text | `@IsDateString` | `@IsDateString() startsAt: string` |
| Allowed values | `@IsIn`, `@IsEnum` | `@IsIn(['user', 'admin']) role` |
| Array | `@IsArray`, `@ArrayMinSize`, `@ArrayMaxSize` | `@IsArray() tags: string[]` |
| Nested object | `@ValidateNested`, `@Type` | `@ValidateNested() address: AddressDto` |
| Optional field | `@IsOptional` | `@IsOptional() name?: string` |
| Conditional field | `@ValidateIf` | validate `adminNote` only for admins |

`@IsString()` also rejects numbers and `null`. `@IsInt()` rejects `"2"` unless a transformation has
already changed it to a number. That difference is why query DTOs need `@Type(() => Number)`.

### A create-user DTO with more rules

```ts title="src/users/dto/create-user.dto.ts"
import {
  IsEmail,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  @Matches(/[A-Z]/, { message: 'password must contain an upper-case letter' })
  @Matches(/[a-z]/, { message: 'password must contain a lower-case letter' })
  @Matches(/\d/, { message: 'password must contain a number' })
  password!: string;

  @IsIn(['user', 'admin'])
  role: 'user' | 'admin' = 'user';
}
```

The `role` field has a default, but a default does not validate a value sent by the client. If the
client sends `"owner"`, `@IsIn` rejects it. If the field is missing, the class property initializer
applies when a class instance is created. Do not use a default to make a required field optional; use
`@IsOptional()` only when the field is genuinely optional.

`@Matches` checks a regular expression. The message explains the rule in words. A client should not
have to read a regular expression to understand what went wrong.

### An update DTO

An update request often sends only one field. Mark each field optional:

```ts title="src/users/dto/update-user.dto.ts"
import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  name?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}
```

`@IsOptional()` skips the other validators when the value is `undefined` or `null`. It does not skip
an empty string. If an empty name is not acceptable, add `@MinLength(1)` after `@IsString()`. If a
field must be present, do not use `@IsOptional()`.

For a full replacement (`PUT`), require every field. For a partial update (`PATCH`), use optional
fields and update only the fields that are present in the service. [Chapter 08](controllers.md) discussed the method
difference.

## Nested objects and arrays

A flat DTO is not enough when the body contains another object. `@ValidateNested()` tells
`class-validator` to validate the nested object, and `@Type()` tells `class-transformer` which class
to create:

```ts title="src/orders/dto/address.dto.ts"
import { IsString, MinLength } from 'class-validator';

export class AddressDto {
  @IsString()
  @MinLength(3)
  street!: string;

  @IsString()
  @MinLength(2)
  city!: string;
}
```

```ts title="src/orders/dto/create-order.dto.ts"
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsString,
  ValidateNested,
} from 'class-validator';
import { AddressDto } from './address.dto';

export class CreateOrderDto {
  @IsString()
  reference!: string;

  @ValidateNested()
  @Type(() => AddressDto)
  shippingAddress!: AddressDto;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AddressDto)
  stops!: AddressDto[];
}
```

- `@ValidateNested()` runs the validators on `shippingAddress`.
- `@Type(() => AddressDto)` is required because the incoming JSON is a plain object. Without it,
  `class-validator` does not know that the nested object should be an `AddressDto`.
- `@ValidateNested({ each: true })` applies nested validation to every element of `stops`.
- `@IsArray()` checks that `stops` is an array before the nested validation runs.
- `@ArrayMinSize(1)` rejects an empty list.

The `@Type()` callback returns the class, not an instance. `() => AddressDto` avoids a circular import
and tells the transformer which constructor to use. This is metadata, not a runtime type annotation.

## Transforming query strings

Query parameters always arrive as text. A page number in the URL is `"2"`, not `2`. A query DTO can
convert it before validation:

```ts title="src/users/dto/list-users-query.dto.ts"
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class ListUsersQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @IsOptional()
  @IsString()
  search?: string;
}
```

`@Type(() => Number)` converts the query text to a number before `@IsInt()` checks it. The defaults
apply when the query parameters are absent. The `@Max(100)` rule prevents a client from asking for a
million rows.

Use the DTO with `@Query()`:

```ts title="src/users/users.controller.ts (list route)"
@Get()
findAll(@Query() query: ListUsersQueryDto) {
  return this.users.findAll(query);
}
```

A query DTO is different from a body DTO: every value starts as text, and only the fields you declare
should be accepted. The global `whitelist` option also applies here.

### `@Transform`

`@Type` chooses a class. `@Transform` changes a value:

```ts title="src/users/dto/create-user.dto.ts (trim example)"
import { Transform } from 'class-transformer';

@Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
@IsString()
@MinLength(2)
name!: string;
```

The transform runs before validation. A name with leading spaces is trimmed, so `"  Ada  "` passes a
`@MinLength(2)` check and is stored as `"Ada"`. Always handle the non-string case; otherwise the
transform can throw a `TypeError` before the validator gets a chance to return a useful message.

A comma-separated query value can become an array:

```ts title="src/users/dto/list-users-query.dto.ts (array transform)"
@Transform(({ value }) =>
  typeof value === 'string' ? value.split(',').map((item) => item.trim()) : value,
)
@IsArray()
@IsString({ each: true })
tags: string[] = [];
```

`{ each: true }` tells `@IsString` to check every element. Without it, the validator expects the whole
value to be a string and reports a confusing error.

## Serialization and `@Exclude`

Validation protects input. **Serialization** protects output. A user record often contains a password
hash, an internal role or an audit field that should never reach a client. `class-transformer` can
exclude those fields:

```ts title="src/users/dto/user-response.dto.ts"
import { Exclude, Expose } from 'class-transformer';

export class UserResponseDto {
  id!: number;
  name!: string;
  email!: string;

  @Exclude()
  passwordHash!: string;

  @Expose({ name: 'created_at' })
  createdAt!: Date;
}
```

`@Exclude()` removes `passwordHash` when the object is serialized. `@Expose({ name: 'created_at' })`
changes the output key from `createdAt` to `created_at`. The property still has its TypeScript name in
code; the API uses the public name.

Enable the serializer interceptor:

```ts title="src/main.ts (fragment)"
import { ClassSerializerInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
```

The interceptor serializes class instances returned by controllers. It does not automatically turn a
plain database object into a `UserResponseDto`. If your repository returns a plain object, create the
DTO explicitly:

```ts title="src/users/users.service.ts (fragment)"
import { plainToInstance } from 'class-transformer';
import { UserResponseDto } from './dto/user-response.dto';

return plainToInstance(UserResponseDto, user);
```

`plainToInstance` copies the plain object into a class instance. The `@Exclude()` metadata then works.
Returning `{ ...user }` or a raw Prisma/TypeORM record bypasses the class metadata and can leak the
password hash. This is one of the most common security mistakes in NestJS APIs.

You can also call `instanceToPlain(user)` manually when you do not want the global interceptor. Both
approaches are valid; pick one and apply it consistently.

## Writing a custom validator

The built-in decorators cover most rules. A business rule such as "a password must contain upper and
lower case letters and a number" can become a reusable decorator.

```ts title="src/common/validators/is-strong-password.validator.ts"
import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'isStrongPassword', async: false })
export class IsStrongPasswordConstraint
  implements ValidatorConstraintInterface
{
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }

    return (
      value.length >= 8 &&
      /[A-Z]/.test(value) &&
      /[a-z]/.test(value) &&
      /\d/.test(value)
    );
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must have 8 characters, upper and lower case letters, and a number`;
  }
}

export function IsStrongPassword(options?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options,
      validator: IsStrongPasswordConstraint,
    });
  };
}
```

- `@ValidatorConstraint` marks the class as a validator and gives it a name for error messages.
- `validate` returns `true` for a valid value and `false` for an invalid one. It must not throw for
  ordinary invalid input.
- `defaultMessage` builds the message. `args.property` is the field name, such as `password`.
- `registerDecorator` attaches the rule to the property. `target: object.constructor` gives the class
  that owns the property.
- The exported function is the decorator factory. It accepts the normal `ValidationOptions` so a
  caller can pass a custom message.

Use it like a built-in decorator:

```ts title="src/users/dto/create-user.dto.ts (custom validator usage)"
import { IsStrongPassword } from '../../common/validators/is-strong-password.validator';

@IsStrongPassword()
password!: string;
```

The validator class is instantiated by `class-validator`; it is not a NestJS provider. If the rule
needs a database or a service, keep the validator synchronous and put the database check in the
service or an async guard instead. Validation should be fast and predictable.

## Conditional validation

`@ValidateIf` applies a rule only when a condition is true:

```ts title="src/users/dto/create-user.dto.ts (conditional field)"
import { IsString, ValidateIf } from 'class-validator';

@ValidateIf((object: CreateUserDto) => object.role === 'admin')
@IsString()
adminNote?: string;
```

The callback receives the object being validated. It can read other fields. Use `@IsOptional()` when
the rule is simply "skip when missing"; use `@ValidateIf` when another value decides whether the field
is required. Do not use `@ValidateIf` to enforce authorization. It checks a shape, not whether the
caller is allowed to set the field.

## Testing a DTO

Validation is easy to test without an HTTP server:

```ts title="src/users/dto/create-user.dto.spec.ts"
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './create-user.dto';

describe('CreateUserDto', () => {
  it('rejects an invalid email', async () => {
    const dto = plainToInstance(CreateUserDto, {
      name: 'Ada',
      email: 'not-an-email',
      password: 'longenough1',
    });

    const errors = await validate(dto);
    const fields = errors.map((error) => error.property);

    expect(fields).toContain('email');
  });
});
```

`validate` returns an array of errors; it does not throw. `plainToInstance` is important for nested
objects and transforms, because `validate` needs a class instance to read the metadata. A test that
passes a plain object may not exercise `@Type` or `@Transform` correctly.

Test the valid case too. A validator that rejects everything is easy to write and hard to notice.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Using an interface for a DTO | Decorators disappear at runtime. | Use a class. |
| Declaring decorators but no pipe | The handler receives unchecked data. | Register `ValidationPipe` globally or on the route. |
| Leaving `whitelist` off | Extra fields reach the service. | Enable whitelisting for request DTOs. |
| Forgetting `@Type` on nested data | Nested validation does not run. | Add `@Type(() => NestedDto)`. |
| Forgetting `@Type` on query numbers | `"2"` fails `@IsInt`. | Convert explicitly with `@Type(() => Number)`. |
| Using `@Exclude` on a plain object | The password field still leaks. | Return a class instance or use `plainToInstance`. |
| Using `@IsOptional` for a required field | Missing data passes silently. | Remove it or add a separate update DTO. |
| Making a custom validator throw | A bad value becomes a server error. | Return `false` and provide a message. |
| Relying on validation for authorization | A valid body can still be forbidden. | Check permission in a guard or service. |
| Enabling implicit conversion everywhere | Values change type unexpectedly. | Prefer explicit `@Type` rules. |

## Practice

!!! example "Exercise 12.1: Validate a create request"

    Create `CreateBookDto` with `title`, `author`, `isbn` and `publishedAt`. Require a title of at
    least two characters, a valid ISBN format, and an ISO date. Send one valid and one invalid body.
    Which fields appear in the error response?

!!! example "Exercise 12.2: Build a query DTO"

    Create `ListBooksQueryDto` with `page`, `limit` and an optional `search`. Convert the numbers with
    `@Type(() => Number)`, enforce `page >= 1` and `1 <= limit <= 100`, and make `search` optional.
    What happens if you remove `@Type`?

!!! example "Exercise 12.3: Hide a secret"

    Add a `passwordHash` field to a response DTO and decorate it with `@Exclude()`. Return a plain
    object from the controller and observe the result. Then return a class instance with
    `plainToInstance` and observe it again. Explain the difference.

## Summary

- TypeScript types are erased at runtime; they are not validation.
- A DTO is a class with validation decorators. An interface cannot carry runtime metadata.
- `class-validator` checks values and `class-transformer` creates instances and transforms values.
- `ValidationPipe` connects the DTO to the request. `whitelist` removes unknown fields and
  `forbidNonWhitelisted` rejects them.
- `transform: true` is needed for class instances and nested `@Type` rules.
- Use `@Type` for nested objects and query numbers, and `@Transform` for value cleanup.
- `@Exclude` protects output only when the returned value is a class instance.
- Custom validators return `false` for invalid input and provide a useful message.
- Test DTOs directly with `plainToInstance` and `validate`.

## Related chapters

- Previous: [Request Lifecycle](lifecycle.md)
- Next: [Requests and Responses](requests-responses.md)
- Controllers and request data: [Controllers](controllers.md)
- Decorators and metadata: [Decorators](decorators.md)
- Pipes and the request pipeline: [Request Lifecycle](lifecycle.md)
- Error responses: [Error Handling](error-handling.md)
- Authentication and authorization: Chapters 17 and 24
