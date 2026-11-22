import 'dart:convert';
import 'package:dalunongji/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'app_navigation_test.dart' as f;
import 'free_service_test.dart' as service;

void main() {
  testWidgets(
    'App confirms agreements on submission and retries without losing its draft',
    (t) async {
      var version = 2;
      var failed = true;
      var accepts = 0;
      var submissions = 0;
      final accepted = <Json>[];
      List<Json> documents() => [
        for (final doc in service.docs)
          if (doc['key'] != 'service-info')
            {
              ...doc,
              'id': (doc['id'] as int) + version * 10,
              'version': version,
              'digest': "${doc['key']}-$version",
            },
      ];
      final m = await f.fixture(
        intercept: (r) async {
          if (r.url.path.endsWith('/merchant/verification')) {
            return service.jsonResponse({
              'documents': documents(),
              'acceptances': accepted,
            });
          }
          if (r.url.path.endsWith('/service-acceptances')) {
            accepts++;
            if (failed) {
              return http.Response(
                jsonEncode({
                  'error': {'code': 'network_error'},
                }),
                503,
              );
            }
            final data = asMap(jsonDecode(r.body));
            expect(data['source'], 'android');
            expect(
              rows(
                data['agreements'],
              ).every((doc) => doc['version'] == version),
              isTrue,
            );
            accepted.addAll(
              documents().map(
                (doc) => {'document_id': doc['id'], 'digest': doc['digest']},
              ),
            );
            return service.jsonResponse({'ok': true});
          }
          if (r.url.path.endsWith('/merchant/contents/12/submit')) {
            submissions++;
            return service.jsonResponse({'ok': true});
          }
          return null;
        },
      );
      await t.pumpWidget(
        f.harness(
          m,
          home: Scaffold(
            body: Builder(
              builder: (context) {
                return Column(
                  children: [
                    const TextField(key: ValueKey('draft')),
                    FilledButton(
                      onPressed: () => submitMerchantMaterial(
                        context,
                        '/merchant/contents/12/submit',
                        {'revision_id': 9},
                      ),
                      child: const Text('提交草稿'),
                    ),
                  ],
                );
              },
            ),
          ),
        ),
      );
      await t.enterText(find.byKey(const ValueKey('draft')), '保留草稿');
      Future<void> submit() async {
        await t.tap(find.text('提交草稿'));
        await t.pumpAndSettle();
      }

      await submit();
      expect(find.byType(NativeMerchantAgreementPrompt), findsOneWidget);
      expect(submissions, 0);
      expect(accepts, 0);
      await t.tap(find.text('取消'));
      await t.pumpAndSettle();
      expect(find.text('保留草稿'), findsOneWidget);
      expect(accepts, 0);

      await submit();
      await t.tap(find.text('同意并继续'));
      await t.pumpAndSettle();
      expect(find.byType(NativeMerchantAgreementPrompt), findsOneWidget);
      expect(submissions, 0);
      failed = false;
      await t.tap(find.text('同意并继续'));
      await t.pumpAndSettle();
      expect(submissions, 1);
      await submit();
      expect(submissions, 2);
      expect(accepts, 2);
      expect(find.byType(NativeMerchantAgreementPrompt), findsNothing);

      version++;
      await submit();
      expect(find.textContaining('v3'), findsWidgets);
      expect(submissions, 2);
      await t.tap(find.text('同意并继续'));
      await t.pumpAndSettle();
      expect(submissions, 3);
      await t.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'App visit statistics entry shows the date range and a searchable product report',
    (t) async {
      t.view.physicalSize = const Size(390, 844);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      final reports = <Uri>[];
      const counts = {
        'showroom_views': 2,
        'showroom_visitors': 1,
        'product_views': 4,
        'product_visitors': 2,
      };
      final m = await f.fixture(
        intercept: (r) async {
          if (!r.url.path.endsWith('/merchant/analytics')) return null;
          reports.add(r.url);
          final query = r.url.queryParameters['q'];
          return service.jsonResponse({
            'summary': counts,
            'daily': [
              {'day': '2026-11-22', ...counts},
            ],
            'products': {
              'items': query == '不存在'
                  ? []
                  : [
                      {'id': 7, 'name': '下架农机', 'views': 4, 'visitors': 2},
                    ],
              'total': query == '不存在' ? 0 : 1,
              'page': 1,
              'page_size': 20,
            },
            'from': '2026-11-16',
            'to': '2026-11-22',
          });
        },
      );
      await t.pumpWidget(
        f.harness(m, home: const Scaffold(body: NativeServiceLinks())),
      );
      await t.tap(find.text('访问统计'));
      await t.pumpAndSettle();
      expect(find.text('协议与提交'), findsNothing);
      expect(reports.first.queryParameters['days'], '7');
      expect(find.text('展厅访问次数'), findsOneWidget);
      await t.tap(find.text('最近 30 天'));
      await t.pumpAndSettle();
      expect(reports.last.queryParameters['days'], '30');
      await t.ensureVisible(find.text('下架农机'));
      expect(find.text('访问 4 次 · 去重访客 2'), findsOneWidget);
      await t.enterText(find.byType(TextField), '不存在');
      await t.testTextInput.receiveAction(TextInputAction.search);
      await t.pumpAndSettle();
      expect(reports.last.queryParameters['q'], '不存在');
      expect(find.text('没有匹配的产品'), findsOneWidget);
      expect(find.text('每日趋势'), findsOneWidget);
      expect(t.takeException(), isNull);
      await t.pumpWidget(const SizedBox());
    },
  );
}
