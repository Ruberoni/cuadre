import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCreateProduct } from "@/api/products";
import { usePageTitle, useStatusAnnouncer } from "@/components/app-layout";
import { ProductForm } from "@/features/products/product-form";
import { defaultProductsSearch } from "@/features/products/search";
import { productsMessages } from "@/messages";

export const Route = createFileRoute("/_app/productos/nuevo")({ component: NewProduct });

function NewProduct() {
  usePageTitle(productsMessages.newPageTitle);
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();
  const createProduct = useCreateProduct();

  return (
    <ProductForm
      isPending={createProduct.isPending}
      onSubmit={(request) => createProduct.mutateAsync(request)}
      onSuccess={async (product) => {
        announce(productsMessages.created(product.sku));
        await navigate({ to: "/productos", search: defaultProductsSearch });
      }}
    />
  );
}
