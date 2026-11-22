part of 'main.dart';

class NativeMerchantAnalytics extends StatelessWidget {
  const NativeMerchantAnalytics({super.key});

  @override
  Widget build(BuildContext context) => const MerchantScaffold(
    title: 'merchantAnalytics',
    body: MerchantAnalyticsReport(),
  );
}

class MerchantAnalyticsReport extends StatefulWidget {
  const MerchantAnalyticsReport({super.key});

  @override
  State<MerchantAnalyticsReport> createState() =>
      _MerchantAnalyticsReportState();
}

class _MerchantAnalyticsReportState extends State<MerchantAnalyticsReport> {
  final search = TextEditingController();
  int days = 7, page = 1;
  String query = '';
  late Future<dynamic> report;
  MerchantSession? session;

  String get request => Uri(
    path: '/merchant/analytics',
    queryParameters: {'days': '$days', 'page': '$page', 'q': query},
  ).toString();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final model = ModelScope.of(context);
    final current = merchantSession(model);
    if (session == current) return;
    session = current;
    report = model.api(request);
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  void applySearch() => setState(() {
    query = search.text.trim();
    page = 1;
    report = ModelScope.of(context).api(request);
  });

  @override
  Widget build(BuildContext context) {
    final m = ModelScope.of(context);
    final zh = m.language == 'zh';
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Wrap(
          spacing: 8,
          children: [
            for (final count in [7, 30, 90])
              ChoiceChip(
                label: Text(zh ? '最近 $count 天' : 'Last $count days'),
                selected: days == count,
                onSelected: (_) => setState(() {
                  days = count;
                  page = 1;
                  report = m.api(request);
                }),
              ),
          ],
        ),
        FutureBuilder<dynamic>(
          key: ValueKey((session, days)),
          future: report,
          builder: (context, snapshot) {
            if (snapshot.hasError) {
              final error = snapshot.error;
              return Column(
                children: [
                  space(),
                  Text(m.t(error is ApiFailure ? error.code : 'network_error')),
                  OutlinedButton(
                    onPressed: () => setState(() {
                      report = m.api(request);
                    }),
                    child: Text(m.t('retry')),
                  ),
                ],
              );
            }
            if (!snapshot.hasData) {
              return const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              );
            }
            final loading = snapshot.connectionState == ConnectionState.waiting;
            final data = asMap(snapshot.data), summary = asMap(data['summary']);
            final products = asMap(data['products']);
            final entries = rows(products['items']);
            final total = (products['total'] as num?)?.toInt() ?? 0;
            final size = (products['page_size'] as num?)?.toInt() ?? 20;
            final metrics = [
              ('showroom_views', zh ? '展厅访问次数' : 'Showroom views'),
              ('showroom_visitors', zh ? '展厅去重访客' : 'Unique showroom visitors'),
              ('product_views', zh ? '产品访问次数' : 'Product views'),
              ('product_visitors', zh ? '产品去重访客' : 'Unique product visitors'),
            ];
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                space(),
                Text(
                  '${data['from']} – ${data['to']} ${zh ? '（北京时间）' : '(Beijing time)'}',
                ),
                space(),
                LayoutBuilder(
                  builder: (context, constraints) => Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final (key, label) in metrics)
                        SizedBox(
                          width: (constraints.maxWidth - 8) / 2,
                          child: Card(
                            margin: EdgeInsets.zero,
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(label),
                                  Text(
                                    '${summary[key] ?? 0}',
                                    style: Theme.of(
                                      context,
                                    ).textTheme.headlineSmall,
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                space(20),
                MerchantVisitTrend(
                  key: ValueKey(days),
                  days: rows(data['daily']),
                ),
                space(20),
                Text(
                  zh ? '产品访问明细' : 'Product visits',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                space(),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: search,
                        maxLength: 200,
                        decoration: InputDecoration(
                          labelText: zh ? '产品名称' : 'Product name',
                          counterText: '',
                        ),
                        textInputAction: TextInputAction.search,
                        onSubmitted: (_) => applySearch(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: applySearch,
                      child: Text(m.t('search')),
                    ),
                  ],
                ),
                if (loading) const LinearProgressIndicator(),
                if (!loading && entries.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    child: Text(
                      query.isEmpty
                          ? (zh ? '暂无产品' : 'No products yet')
                          : (zh ? '没有匹配的产品' : 'No matching products'),
                    ),
                  ),
                if (!loading) ...[
                  for (final item in entries)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(m.content(item, 'name')),
                      subtitle: Text(
                        zh
                            ? '访问 ${item['views']} 次 · 去重访客 ${item['visitors']}'
                            : '${item['views']} views · ${item['visitors']} unique visitors',
                      ),
                    ),
                ],
                if (!loading && total > size)
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      TextButton(
                        onPressed: page > 1
                            ? () => setState(() {
                                page--;
                                report = m.api(request);
                              })
                            : null,
                        child: Text(zh ? '上一页' : 'Previous'),
                      ),
                      Text('$page / ${(total + size - 1) ~/ size}'),
                      TextButton(
                        onPressed: page * size < total
                            ? () => setState(() {
                                page++;
                                report = m.api(request);
                              })
                            : null,
                        child: Text(zh ? '下一页' : 'Next'),
                      ),
                    ],
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class MerchantVisitTrend extends StatefulWidget {
  final List<Json> days;
  const MerchantVisitTrend({super.key, required this.days});

  @override
  State<MerchantVisitTrend> createState() => _MerchantVisitTrendState();
}

class _MerchantVisitTrendState extends State<MerchantVisitTrend> {
  final scroll = ScrollController();
  bool visitors = false;
  int? selected;

  @override
  void dispose() {
    scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final zh = ModelScope.of(context).language == 'zh';
    final suffix = visitors ? 'visitors' : 'views';
    final showroom = zh ? '展厅' : 'Showroom';
    final products = zh ? '产品' : 'Products';
    final bars = [
      for (final row in widget.days)
        (
          day: row['day'].toString(),
          showroom: (row['showroom_$suffix'] as num?)?.toInt() ?? 0,
          products: (row['product_$suffix'] as num?)?.toInt() ?? 0,
        ),
    ];
    if (bars.isEmpty) return const SizedBox.shrink();
    final current = selected ?? bars.length - 1;
    final largest = bars.fold(
      1,
      (total, b) => max(total, max(b.showroom, b.products)),
    );
    final colors = Theme.of(context).colorScheme;
    String label(int index) {
      final row = bars[index];
      return '${row.day} · $showroom ${row.showroom} · $products ${row.products}';
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          zh ? '每日趋势' : 'Daily trends',
          style: Theme.of(context).textTheme.titleLarge,
        ),
        Wrap(
          spacing: 8,
          children: [
            ChoiceChip(
              label: Text(zh ? '访问次数' : 'Views'),
              selected: !visitors,
              onSelected: (_) => setState(() => visitors = false),
            ),
            ChoiceChip(
              label: Text(zh ? '去重访客' : 'Unique visitors'),
              selected: visitors,
              onSelected: (_) => setState(() => visitors = true),
            ),
          ],
        ),
        Text(label(current), style: Theme.of(context).textTheme.bodySmall),
        space(),
        SizedBox(
          height: 84,
          child: LayoutBuilder(
            builder: (context, constraints) => ListView.builder(
              controller: scroll,
              scrollDirection: Axis.horizontal,
              itemExtent: max(20.0, constraints.maxWidth / bars.length),
              itemCount: bars.length,
              itemBuilder: (context, index) {
                final row = bars[index];
                return Semantics(
                  label: label(index),
                  button: true,
                  selected: index == current,
                  child: InkWell(
                    onTap: () => setState(() => selected = index),
                    child: ColoredBox(
                      color: index == current
                          ? colors.surfaceContainerHighest
                          : Colors.transparent,
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Container(
                            width: 7,
                            height: 80 * row.showroom / largest,
                            color: colors.primary,
                          ),
                          const SizedBox(width: 2),
                          Container(
                            width: 7,
                            height: 80 * row.products / largest,
                            color: colors.tertiary,
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ),
        space(),
        Wrap(
          spacing: 12,
          children: [
            Text('● $showroom', style: TextStyle(color: colors.primary)),
            Text('● $products', style: TextStyle(color: colors.tertiary)),
          ],
        ),
      ],
    );
  }
}
