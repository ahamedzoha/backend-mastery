import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AppException } from '../shared/app.exception.js';
import { AuthGuard, type AuthUser } from '../shared/auth.guard.js';
import { CurrentUser } from '../shared/current-user.decorator.js';
import { idParam } from '../shared/validation.js';
import { TenantDb } from './tenant-db.js';

const productBody = z.object({
  name: z.string().trim().min(1).max(200),
  priceCents: z.number().int().min(0).max(100_000_000),
});

// 404 for another company's product too. A 403 would confirm that the id exists.
const notFound = () => new AppException(404, 'NOT_FOUND', 'Product not found');

// Every query names the tenant itself AND runs inside forTenant. The first is how the code should
// read; the second is what saves us the day someone forgets the first.
@Controller('products')
@UseGuards(AuthGuard)
export class ProductsController {
  constructor(private readonly db: TenantDb) {}

  @Get()
  list(@CurrentUser() { tenantId }: AuthUser) {
    return this.db.forTenant(tenantId, (products) =>
      products.find({ where: { tenantId }, order: { id: 'ASC' } }),
    );
  }

  @Post()
  create(
    @Body({ schema: productBody }) body: z.infer<typeof productBody>,
    @CurrentUser() { id: createdBy, tenantId }: AuthUser,
  ) {
    return this.db.forTenant(tenantId, (products) =>
      products.save({ ...body, tenantId, createdBy }),
    );
  }

  @Get(':id')
  async get(
    @Param('id', { schema: idParam }) id: number,
    @CurrentUser() { tenantId }: AuthUser,
  ) {
    const product = await this.db.forTenant(tenantId, (products) =>
      products.findOneBy({ id, tenantId }),
    );
    if (!product) throw notFound();
    return product;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id', { schema: idParam }) id: number,
    @CurrentUser() { tenantId }: AuthUser,
  ) {
    const { affected } = await this.db.forTenant(tenantId, (products) =>
      products.delete({ id, tenantId }),
    );
    if (!affected) throw notFound();
  }
}
