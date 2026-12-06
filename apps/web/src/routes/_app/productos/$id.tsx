import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ApiFailureError } from "@/api/client";
import { useProduct, useUpdateProduct } from "@/api/products";
import { usePageTitle, useStatusAnnouncer } from "@/components/app-layout";
import { EmptyState } from "@/components/empty-state";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProductForm } from "@/features/products/product-form";
import { defaultProductsSearch } from "@/features/products/search";
import { productsMessages } from "@/messages";

export const Route = createFileRoute("/_app/productos/$id")({ component: EditProduct });

function EditProduct() {
  usePageTitle(productsMessages.editPageTitle);
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const announce = useStatusAnnouncer();
  // Enabled for every role that reads products so a read-only user who opens the edit URL directly
  // sees the form and gets the API's 403 alert on submit (acceptance criterion #5).
  const productQuery = useProduct(id);
  const updateProduct = useUpdateProduct(id);
  const [notFoundId, setNotFoundId] = useState<string | undefined>(undefined);

  const isNotFound =
    notFoundId === id ||
    (productQuery.isError &&
      productQuery.error instanceof ApiFailureError &&
      productQuery.error.failure.code === "NOT_FOUND");

  if (isNotFound) {
    return (
      <div className="max-w-(--form-max-width)">
        <EmptyState
          title={productsMessages.notFound.title}
          description={productsMessages.notFound.description}
          action={
            <Button asChild variant="outline">
              <Link to="/productos" search={defaultProductsSearch}>
                {productsMessages.notFound.backToList}
              </Link>
            </Button>
          }
        />
      </div>
    );
  }

  if (productQuery.isPending) {
    return (
      <div aria-busy="true" className="grid max-w-(--form-max-width) grid-cols-2 gap-4">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="col-span-2 h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }

  if (productQuery.isError || productQuery.data === undefined) {
    return (
      <div className="flex max-w-(--form-max-width) flex-col gap-4">
        <Alert variant="destructive" className="flex items-center justify-between gap-4">
          <span>{productsMessages.detailLoadError}</span>
          <Button
            variant="outline"
            loading={productQuery.isFetching}
            onClick={() => void productQuery.refetch()}
          >
            {productsMessages.retry}
          </Button>
        </Alert>
        <div>
          <Button asChild variant="outline">
            <Link to="/productos" search={defaultProductsSearch}>
              {productsMessages.notFound.backToList}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <ProductForm
      key={productQuery.data.id}
      initialProduct={productQuery.data}
      isPending={updateProduct.isPending}
      onSubmit={(request) => updateProduct.mutateAsync(request)}
      onNotFound={() => setNotFoundId(id)}
      onSuccess={async (product) => {
        announce(productsMessages.updated(product.sku));
        await navigate({ to: "/productos", search: defaultProductsSearch });
      }}
    />
  );
}
