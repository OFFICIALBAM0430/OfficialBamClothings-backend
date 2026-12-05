# Product Catalogue API

Base URL: `/api/v1/catalogue`

All admin endpoints require a valid Bearer access token and a current database role of `ADMIN` or `SUPER_ADMIN`. Public catalogue endpoints return active products and active categories only.

## Public endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/categories` | List active categories and their active subcategories |
| GET | `/products` | Paginated active product listing |
| GET | `/products/:slug` | Get an active product with active variants and images |

Product listing query parameters:
- `page`: page number (default 1)
- `limit`: records per page (default 20, maximum 100)
- `category`: category slug
- `collection_type`: `MEN`, `WOMEN`, or `ACCESSORIES`
- `featured`: `true` or `false`
- `search`: product name or short-description search

## Admin category endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/admin/categories` | Create a category |
| PATCH | `/admin/categories/:id` | Update category fields |
| DELETE | `/admin/categories/:id` | Deactivate category (soft delete) |

Category creation body:
```json
{
  "name": "Men",
  "slug": "men",
  "description": "Men's collection",
  "display_order": 1,
  "is_active": true
}
```

A subcategory may include `parent_id`.

## Admin product endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/admin/products` | Create a product draft or publish immediately |
| PATCH | `/admin/products/:id` | Update product details or status |
| DELETE | `/admin/products/:id` | Archive a product (soft delete) |
| POST | `/admin/products/:productId/variants` | Add a size/colour/SKU variant |
| PATCH | `/admin/variants/:id` | Update a variant and its price |
| POST | `/admin/products/:productId/images` | Add a product or variant image URL |
| DELETE | `/admin/images/:id` | Delete a product image |

Product creation body:
```json
{
  "category_id": 1,
  "name": "Classic Oxford Shirt",
  "slug": "classic-oxford-shirt",
  "collection_type": "MEN",
  "short_description": "A premium everyday shirt",
  "status": "DRAFT",
  "is_featured": false
}
```

Variant creation body:
```json
{
  "sku": "OBC-OXFORD-WHT-M",
  "size": "M",
  "color": "White",
  "price_minor": 4500000,
  "currency_code": "NGN",
  "attributes": {
    "fit": "Regular"
  }
}
```

Prices are stored as integer minor units. For NGN, `4500000` represents ₦45,000. The variant stores its own currency code so a product can have different size/colour variants and currency-specific prices. Do not send decimal major-unit prices.

Images are supplied as externally hosted HTTPS/HTTP URLs; this API does not upload image binaries. The frontend/admin application should upload images to the chosen media storage provider and then save the returned URL here.

## Important behaviour

- Product deletion archives the product; it does not physically delete historical catalogue records.
- Category deletion deactivates the category.
- A product is visible publicly only when its status is `ACTIVE` and its category is active.
- A product variant's price is stored in `price_minor` with `currency_code`.
- Inventory is managed separately through `/api/v1/inventory`; creating a product or variant does not create stock automatically.
- Slugs and SKUs must be unique.
