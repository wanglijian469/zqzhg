part of 'main.dart';

typedef MerchantSession = ({String token, String scope});

MerchantSession merchantSession(AppModel model) =>
    (token: model.token, scope: model.scope);

Future<List<Json>> pendingNativeMerchantAgreements(
  AppModel model,
  MerchantSession session,
) async {
  final state = asMap(await model.api('/merchant/verification'));
  if (merchantSession(model) != session) throw ApiFailure('unauthorized');
  final docs = rows(state['documents']);
  final accepted = rows(state['acceptances']);
  final required = ['terms', 'privacy', 'showroom-agreement'];
  final pending = <Json>[];
  for (final key in required) {
    final current = docs.where((doc) => doc['key'] == key).firstOrNull;
    if (current == null) throw ApiFailure('agreement_required');
    if (!accepted.any(
      (a) =>
          a['document_id'] == current['id'] && a['digest'] == current['digest'],
    )) {
      pending.add(current);
    }
  }
  return pending;
}

Future<bool> submitMerchantMaterial(
  BuildContext context,
  String path,
  Json data,
) async {
  if (!context.mounted) return false;
  final model = ModelScope.of(context);
  final session = merchantSession(model);

  Future<bool> confirm() async {
    final pending = await pendingNativeMerchantAgreements(model, session);
    if (!context.mounted) return false;
    if (pending.isEmpty) return true;
    return await showDialog<bool>(
          context: context,
          barrierDismissible: false,
          builder: (_) => NativeMerchantAgreementPrompt(
            model: model,
            session: session,
            documents: pending,
          ),
        ) ==
        true;
  }

  Future<void> send() async {
    if (merchantSession(model) != session) throw ApiFailure('unauthorized');
    await model.api(path, method: 'POST', data: data);
  }

  if (!await confirm() || !context.mounted) return false;
  try {
    await send();
  } on ApiFailure catch (error) {
    if (error.code != 'agreement_required' ||
        merchantSession(model) != session) {
      rethrow;
    }
    if (!await confirm() || !context.mounted) return false;
    await send();
  }
  return true;
}

class NativeMerchantAgreementPrompt extends StatefulWidget {
  final AppModel model;
  final MerchantSession session;
  final List<Json> documents;
  const NativeMerchantAgreementPrompt({
    super.key,
    required this.model,
    required this.session,
    required this.documents,
  });

  @override
  State<NativeMerchantAgreementPrompt> createState() =>
      _NativeMerchantAgreementPromptState();
}

class _NativeMerchantAgreementPromptState
    extends State<NativeMerchantAgreementPrompt> {
  late List<Json> documents = widget.documents;
  bool busy = false;
  String error = '';

  Future<void> accept() async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final model = widget.model;
      if (merchantSession(model) != widget.session) {
        throw ApiFailure('unauthorized');
      }
      await model.api(
        '/merchant/service-acceptances',
        method: 'POST',
        data: {
          'agreements': serviceAgreementRefs(documents),
          'source': Platform.isIOS ? 'ios' : 'android',
        },
      );
      if (mounted) Navigator.pop(context, true);
    } on ApiFailure catch (failure) {
      if (failure.code != 'agreement_required') {
        if (mounted) setState(() => error = failure.code);
        return;
      }
      try {
        final current = await pendingNativeMerchantAgreements(
          widget.model,
          widget.session,
        );
        if (!mounted) return;
        if (current.isEmpty) {
          Navigator.pop(context, true);
        } else {
          setState(() {
            documents = current;
            error = failure.code;
          });
        }
      } on ApiFailure catch (reloadFailure) {
        if (mounted) setState(() => error = reloadFailure.code);
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final m = widget.model;
    final zh = m.language == 'zh';
    return PopScope(
      canPop: !busy,
      child: AlertDialog(
        scrollable: true,
        title: Text(zh ? '确认当前服务协议' : 'Review the current service agreements'),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              zh
                  ? '请阅读下列协议中有关资料公开、内容权利、平台审核和个人信息处理的条款。确认后将继续本次操作。'
                  : 'Review the terms on publication, content rights, platform review, and personal information before continuing.',
            ),
            for (final doc in documents)
              TextButton(
                onPressed: busy
                    ? null
                    : () => push(
                        context,
                        NativeServicesScreen(
                          documentKey: doc['key'].toString(),
                          documentVersion: (doc['version'] as num?)?.toInt(),
                        ),
                      ),
                child: Text('${m.content(doc, 'title')} · v${doc['version']}'),
              ),
            if (error.isNotEmpty)
              Text(
                m.t(error),
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: busy ? null : () => Navigator.pop(context, false),
            child: Text(m.t('cancel')),
          ),
          FilledButton(
            onPressed: busy ? null : accept,
            child: Text(
              busy
                  ? m.t('loading')
                  : zh
                  ? '同意并继续'
                  : 'Agree and continue',
            ),
          ),
        ],
      ),
    );
  }
}
