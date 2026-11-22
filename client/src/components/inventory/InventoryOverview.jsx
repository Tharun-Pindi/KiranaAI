import React from 'react';
import {
  Boxes,
  IndianRupee,
  AlertTriangle,
  AlertOctagon,
  Clock,
  Ban,
} from 'lucide-react';

export default function InventoryOverview({ metrics, loading, isOwner = true }) {
  if (loading) {
    const cardCount = isOwner ? 6 : 5;
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${isOwner ? 'xl:grid-cols-6' : 'xl:grid-cols-5'} gap-4 mb-8`}>
        {[...Array(cardCount)].map((_, i) => (
          <div
            key={i}
            className="bg-surface rounded-2xl border border-border p-5 animate-pulse"
          >
            <div className="h-4 bg-gray-200 rounded w-1/2 mb-3"></div>
            <div className="h-8 bg-gray-200 rounded w-3/4"></div>
          </div>
        ))}
      </div>
    );
  }

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(amount || 0);
  };

  const allCards = [
    {
      title: 'Sellable Stock',
      value: (metrics?.totalSellableStock || 0).toLocaleString('en-IN', {
        maximumFractionDigits: 3,
      }),
      subtitle: 'Active & valid units',
      icon: Boxes,
      iconColor: 'text-accent',
      bgColor: 'bg-softGreen',
      testId: 'metric-sellable-stock',
    },
    ...(isOwner
      ? [
          {
            title: 'Stock Valuation',
            value: formatCurrency(metrics?.totalValuation || 0),
            subtitle: 'Cost basis of sellable stock',
            icon: IndianRupee,
            iconColor: 'text-accent',
            bgColor: 'bg-softGreen',
            testId: 'metric-valuation',
          },
        ]
      : []),
    {
      title: 'Low Stock Alert',
      value: metrics?.lowStockCount || 0,
      subtitle: 'Products at or below min',
      icon: AlertTriangle,
      iconColor: 'text-amber-600',
      bgColor: 'bg-warning',
      testId: 'metric-low-stock',
    },
    {
      title: 'Out of Stock',
      value: metrics?.outOfStockCount || 0,
      subtitle: 'Products with 0 sellable',
      icon: AlertOctagon,
      iconColor: 'text-red-600',
      bgColor: 'bg-danger',
      testId: 'metric-out-of-stock',
    },
    {
      title: 'Expiring Soon',
      value: metrics?.expiringSoonBatchCount || 0,
      subtitle: 'Batches within 30 days',
      icon: Clock,
      iconColor: 'text-amber-600',
      bgColor: 'bg-warning',
      testId: 'metric-expiring-soon',
    },
    {
      title: 'Expired Batches',
      value: metrics?.expiredBatchCount || 0,
      subtitle: 'Batches past expiry date',
      icon: Ban,
      iconColor: 'text-red-600',
      bgColor: 'bg-danger',
      testId: 'metric-expired-batches',
    },
  ];

  const cards = allCards;

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${isOwner ? 'xl:grid-cols-6' : 'xl:grid-cols-5'} gap-4 mb-8`}>
      {cards.map((card) => {
        const IconComponent = card.icon;
        return (
          <div
            key={card.title}
            data-testid={card.testId}
            className="bg-surface rounded-2xl border border-border p-5 shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-secondary uppercase tracking-wider">
                {card.title}
              </span>
              <div
                className={`w-8 h-8 rounded-lg ${card.bgColor} ${card.iconColor} flex items-center justify-center`}
              >
                <IconComponent className="w-4 h-4" />
              </div>
            </div>
            <div>
              <div className="text-2xl font-bold text-primary tracking-tight">
                {card.value}
              </div>
              <div className="text-xs text-secondary mt-1">{card.subtitle}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
