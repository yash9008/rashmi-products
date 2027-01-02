"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ProductItem } from "@/types/ledger";

export interface ProductsCatalogSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: ProductItem[];
  productsCount?: number;
  onDeleteDisabledCheck?: (name: string) => boolean;
  onAddProduct: (product: Omit<ProductItem, "id" | "createdAt">) => void;
  onUpdateProduct: (
    id: string,
    patch: Partial<
      Pick<
        ProductItem,
        | "name"
        | "marathiName"
        | "defaultPacketRate"
        | "defaultPieceRate"
        | "defaultKgRate"
      >
    >
  ) => void;
  onDeleteProduct: (id: string) => void;
}

export function ProductsCatalogSheet({
  open: productsOpen,
  onOpenChange: setProductsOpen,
  products,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
}: ProductsCatalogSheetProps) {
  const [newProdName, setNewProdName] = React.useState("");
  const [newProdMarathi, setNewProdMarathi] = React.useState("");
  const [newProdUnitType, setNewProdUnitType] = React.useState<
    "pkt-pc" | "pc-only" | "pc-kg" | "kg-only"
  >("pkt-pc");
  const [newProdPktRate, setNewProdPktRate] = React.useState("");
  const [newProdPcRate, setNewProdPcRate] = React.useState("");
  const [newProdKgRate, setNewProdKgRate] = React.useState("");

  const handleAddNewProduct = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newProdName.trim();
    if (!name) {
      toast.error("Enter product name");
      return;
    }
    const pktRate = Number(newProdPktRate.trim());
    const pcRate = Number(newProdPcRate.trim());
    const kgRate = Number(newProdKgRate.trim());
    const unitConfig: Record<
      typeof newProdUnitType,
      Pick<ProductItem, "defaultUnit" | "allowedUnits" | "piecesPerPacket">
    > = {
      "pkt-pc": {
        defaultUnit: "pkt",
        allowedUnits: ["pkt", "pc"],
        piecesPerPacket: 2,
      },
      "pc-only": { defaultUnit: "pc", allowedUnits: ["pc"] },
      "pc-kg": { defaultUnit: "pc", allowedUnits: ["pc", "kg"] },
      "kg-only": { defaultUnit: "kg", allowedUnits: ["kg"] },
    };
    const config = unitConfig[newProdUnitType];

    onAddProduct({
      name,
      marathiName: newProdMarathi.trim() || undefined,
      defaultUnit: config.defaultUnit,
      allowedUnits: config.allowedUnits,
      piecesPerPacket: config.piecesPerPacket,
      defaultPacketRate:
        config.allowedUnits.includes("pkt") &&
        Number.isFinite(pktRate) &&
        pktRate > 0
          ? pktRate
          : undefined,
      defaultPieceRate:
        config.allowedUnits.includes("pc") &&
        Number.isFinite(pcRate) &&
        pcRate > 0
          ? pcRate
          : undefined,
      defaultKgRate:
        config.allowedUnits.includes("kg") &&
        Number.isFinite(kgRate) &&
        kgRate > 0
          ? kgRate
          : undefined,
    });

    setNewProdName("");
    setNewProdMarathi("");
    setNewProdPktRate("");
    setNewProdPcRate("");
    setNewProdKgRate("");
    setNewProdUnitType("pkt-pc");
  };

  return (
      <Sheet open={productsOpen} onOpenChange={setProductsOpen}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto bg-card p-0 sm:max-w-md"
        >
          <SheetHeader className="border-b border-border bg-surface-warm px-5 py-4">
            <SheetTitle className="text-base font-semibold text-foreground">
              Products &amp; Rates
            </SheetTitle>
            <SheetDescription className="text-xs text-muted-foreground">
              Packet items default to 2 pcs per packet; Kg items accept decimal
              weights. Customer-specific rates are remembered automatically.
            </SheetDescription>
          </SheetHeader>

          <div className="flex flex-col gap-5 p-5">
            <div className="flex flex-col gap-3">
              {products.map((prod) => {
                const allowsPkt = prod.allowedUnits.includes("pkt");
                const allowsPc = prod.allowedUnits.includes("pc");
                const allowsKg = prod.allowedUnits.includes("kg");
                const unitDescription = allowsPkt
                  ? `Packet (${prod.piecesPerPacket ?? 2} pcs/pkt)${allowsPc ? " or Piece" : ""}${allowsKg ? " or Kg" : ""}`
                  : allowsPc && allowsKg
                    ? "Piece or Kg"
                    : allowsKg
                      ? "Kg only"
                      : "Piece only";
                return (
                  <div
                    key={prod.id}
                    className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface-warm p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-semibold text-foreground">
                          {prod.name}
                          {prod.marathiName && (
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {prod.marathiName}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {unitDescription}
                        </div>
                      </div>

                      {products.length > 1 && (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`Remove ${prod.name}`}
                          onClick={() => onDeleteProduct(prod.id)}
                          className="size-11 text-muted-foreground hover:bg-expense-soft hover:text-expense sm:size-7"
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {allowsPkt && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Packet Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultPacketRate !== undefined
                                ? String(prod.defaultPacketRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultPacketRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultPacketRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}

                      {allowsPc && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Piece Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultPieceRate !== undefined
                                ? String(prod.defaultPieceRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultPieceRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultPieceRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}

                      {allowsKg && (
                        <div className="flex flex-col gap-1">
                          <label className="text-[11px] font-medium text-muted-foreground">
                            Kg Rate (₹)
                          </label>
                          <Input
                            type="number"
                            min="0"
                            step="any"
                            placeholder="Optional"
                            value={
                              prod.defaultKgRate !== undefined
                                ? String(prod.defaultKgRate)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (!raw) {
                                onUpdateProduct(prod.id, {
                                  defaultKgRate: undefined,
                                });
                                return;
                              }
                              const num = Number(raw);
                              if (Number.isFinite(num) && num >= 0) {
                                onUpdateProduct(prod.id, {
                                  defaultKgRate: num,
                                });
                              }
                            }}
                            className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <Separator />

            <form
              onSubmit={handleAddNewProduct}
              className="flex flex-col gap-3"
            >
              <h3 className="text-xs font-semibold text-foreground">
                Add Product
              </h3>

              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={newProdName}
                  onChange={(e) => setNewProdName(e.target.value)}
                  placeholder="English name (e.g., Gulpoli)"
                  className="h-11 bg-card text-base sm:h-8 sm:text-sm"
                />
                <Input
                  value={newProdMarathi}
                  onChange={(e) => setNewProdMarathi(e.target.value)}
                  placeholder="Marathi (optional)"
                  className="h-11 bg-card text-base sm:h-8 sm:text-sm"
                />
              </div>

              <ToggleGroup
                value={[newProdUnitType]}
                onValueChange={(vals) => {
                  const next = vals[vals.length - 1];
                  if (
                    next === "pkt-pc" ||
                    next === "pc-only" ||
                    next === "pc-kg" ||
                    next === "kg-only"
                  ) {
                    setNewProdUnitType(next);
                  }
                }}
                spacing={0}
                className="grid w-full grid-cols-2 gap-1 rounded-lg bg-muted p-0.5 dark:bg-background"
                aria-label="Unit type"
              >
                <ToggleGroupItem
                  value="pkt-pc"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Packet &amp; Piece
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pc-only"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Piece only
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pc-kg"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Piece &amp; Kg
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="kg-only"
                  className="h-11 rounded-md border-0 text-xs font-medium text-muted-foreground aria-pressed:bg-card aria-pressed:shadow-[0_1px_2px_rgba(22,22,20,0.06)] aria-pressed:text-foreground sm:h-7.5"
                >
                  Kg only
                </ToggleGroupItem>
              </ToggleGroup>

              <div className="grid grid-cols-2 gap-2">
                {newProdUnitType === "pkt-pc" && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdPktRate}
                    onChange={(e) => setNewProdPktRate(e.target.value)}
                    placeholder="Packet ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
                {(newProdUnitType === "pkt-pc" ||
                  newProdUnitType === "pc-only" ||
                  newProdUnitType === "pc-kg") && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdPcRate}
                    onChange={(e) => setNewProdPcRate(e.target.value)}
                    placeholder="Piece ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
                {(newProdUnitType === "pc-kg" ||
                  newProdUnitType === "kg-only") && (
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={newProdKgRate}
                    onChange={(e) => setNewProdKgRate(e.target.value)}
                    placeholder="Kg ₹ (optional)"
                    className="num-tabular h-11 bg-card text-right text-base sm:h-8 sm:text-sm"
                  />
                )}
              </div>

              <Button type="submit" size="sm" className="h-11 text-xs font-medium sm:h-8.5">
                <Plus data-icon="inline-start" />
                <span>Add Product</span>
              </Button>
            </form>
          </div>
        </SheetContent>
      </Sheet>

  );
}
