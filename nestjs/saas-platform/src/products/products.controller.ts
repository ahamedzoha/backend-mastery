import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { AuthGuard, type AuthUser } from '../shared/auth.guard.js';
import { CurrentUser } from '../shared/current-user.decorator.js';
import { Product } from './product.entity.js';

const productBody = z.object({
  name: z.string().trim().min(1).max(200),
  priceCents: z.number().int().min(0).max(100_000_000),
});

@Controller('products')
@UseGuards(AuthGuard)
export class ProductsController {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
  ) {}

  @Get()
  list() {
    return this.products.find({ order: { id: 'ASC' } });
  }

  @Post()
  create(
    @Body({ schema: productBody }) body: z.infer<typeof productBody>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.products.save({ ...body, createdBy: user.id });
  }
}
