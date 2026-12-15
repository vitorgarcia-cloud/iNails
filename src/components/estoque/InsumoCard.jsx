import React from 'react';
import { formatMoeda } from '../../utils/formatters';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';

export function InsumoCard({ insumo, onDelete, onEdit }) {
  const limiteAlerta = insumo.qtd_minima_alerta !== undefined ? insumo.qtd_minima_alerta : 1;
  const qtdEstoque = insumo.qtd_reserva ?? 0;
  const alertaEstoque = qtdEstoque <= limiteAlerta;

  const handleCardClick = () => {
    if (onEdit) {
      onEdit(insumo);
    }
  };

  return (
    <div
      onClick={handleCardClick}
      className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 h-full transition-all shadow-xs ${
        onEdit ? 'cursor-pointer active:scale-[0.98]' : ''
      } ${
        alertaEstoque
          ? 'bg-rose-50/75 border-rose-300 hover:border-rose-400 hover:shadow-sm'
          : 'bg-white border-slate-200/80 hover:border-brand-300 hover:shadow-sm'
      }`}
    >
      {/* Linha 1: Nome do produto + X no canto superior direito */}
      <div>
        <div className="flex items-start justify-between gap-1.5">
          <h4 className="text-xs font-bold text-slate-800 leading-snug line-clamp-2 flex-1">
            {insumo.nome}
          </h4>

          {onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(insumo.id);
              }}
              className="p-0.5 -mr-1 -mt-1 text-slate-300 hover:text-rose-500 rounded-lg hover:bg-white/80 transition-colors shrink-0"
              title="Excluir item"
              aria-label="Excluir item"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Linha 2: Valor (apenas representativo) */}
        <p className="text-[11px] font-semibold text-slate-500 mt-1">
          {formatMoeda(insumo.valor || 0)}
        </p>
      </div>

      {/* Linha 3: QTD em destaque + símbolo de status (acabando ou bom) */}
      <div
        className={`flex items-center justify-between pt-2 border-t ${
          alertaEstoque ? 'border-rose-200/80' : 'border-slate-100'
        }`}
      >
        <div className="flex items-baseline gap-1.5">
          <span
            className={`text-xl font-black leading-none ${
              alertaEstoque ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {qtdEstoque}
          </span>
          <span
            className={`text-[10px] font-bold uppercase tracking-wide ${
              alertaEstoque ? 'text-rose-600' : 'text-slate-400'
            }`}
          >
            qtd
          </span>
        </div>

        {alertaEstoque ? (
          <div
            className="w-7 h-7 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0"
            title="Estoque baixo"
          >
            <AlertTriangle className="w-4 h-4" />
          </div>
        ) : (
          <div
            className="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"
            title="Estoque bom"
          >
            <CheckCircle2 className="w-4 h-4" />
          </div>
        )}
      </div>
    </div>
  );
}

export default InsumoCard;
